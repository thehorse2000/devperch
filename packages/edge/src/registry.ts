import type { Duplex } from "node:stream";

/**
 * §7.3 / §14 — the edge registry: `slug ↔ projectId ↔ owner`. In v1 this is an
 * in-memory store (a single edge process). It owns two things:
 *
 *   1. **Reservations** — persistent `Project` rows (`slug` reserved for an owner).
 *   2. **Live bindings** — the currently-connected tunnel for a slug. Exactly one
 *      live binding per slug is allowed (§11), with an explicit force-takeover.
 *
 * The transport (SSH in v1, WSS in v2) is abstracted behind {@link TunnelConnection}
 * so the router never needs to know how a stream to the client is opened.
 */

// ---------------------------------------------------------------------------
// Data model (§14)
// ---------------------------------------------------------------------------

export interface Owner {
  id: string;
  handle: string;
  createdAt: number;
}

export interface Project {
  id: string;
  slug: string;
  ownerId: string;
  wildcard: boolean;
  createdAt: number;
}

export interface Token {
  id: string;
  ownerId: string;
  /** When set, this token may only bind the given project. */
  projectId?: string;
  /** SHA-256 of the raw token value; the raw value is never stored. */
  hash: string;
  name: string;
  createdAt: number;
  lastUsedAt?: number;
}

/** A live tunnel = ephemeral; disappears when the client disconnects (§14). */
export interface Binding {
  slug: string;
  projectId?: string;
  wildcard: boolean;
  connId: string;
  connectedAt: number;
}

/**
 * Transport-agnostic handle to a connected client. The router calls
 * {@link openStream} once per incoming request/upgrade to get a duplex piped to
 * the client's local inspect-proxy.
 */
export interface TunnelConnection {
  connId: string;
  /** Open a proxied duplex stream to the client's forwarded local target. */
  openStream(origin: StreamOrigin): Promise<Duplex>;
  /** Terminate the underlying transport. */
  close(): void;
}

export interface StreamOrigin {
  srcIp: string;
  srcPort: number;
}

interface LiveBinding {
  binding: Binding;
  conn: TunnelConnection;
}

export interface RegistryOptions {
  /** Apex domain the edge serves, e.g. `devperch.com`. */
  baseDomain: string;
}

export class SlugTakenError extends Error {
  constructor(public slug: string) {
    super(`slug "${slug}" already has a live binding`);
    this.name = "SlugTakenError";
  }
}

export class Registry {
  readonly baseDomain: string;

  private readonly owners = new Map<string, Owner>();
  private readonly projectsBySlug = new Map<string, Project>();
  private readonly tokensByHash = new Map<string, Token>();
  private readonly live = new Map<string, LiveBinding>();

  constructor(opts: RegistryOptions) {
    this.baseDomain = opts.baseDomain.replace(/^\.+|\.+$/g, "").toLowerCase();
  }

  // --- Owners / projects / tokens (reservation side) ----------------------

  addOwner(owner: Owner): Owner {
    this.owners.set(owner.id, owner);
    return owner;
  }

  /** Reserve a slug for an owner (idempotent on slug). */
  reserveProject(project: Project): Project {
    this.projectsBySlug.set(project.slug, project);
    return project;
  }

  getProject(slug: string): Project | undefined {
    return this.projectsBySlug.get(slug);
  }

  /** Register a token by its precomputed hash (raw value never stored). */
  addToken(token: Token): Token {
    this.tokensByHash.set(token.hash, token);
    return token;
  }

  /**
   * Decide whether a presented token may bind `slug`:
   *   - unreserved slug  → anyone may bind (anonymous / first-come);
   *   - reserved slug     → the token must belong to the owner, and if the token
   *     is project-scoped it must match the reserved project (§6, §11).
   */
  mayBind(slug: string, tokenHash?: string): boolean {
    const project = this.projectsBySlug.get(slug);
    if (!project) return true; // anonymous or not-yet-reserved
    if (!tokenHash) return false;
    const token = this.tokensByHash.get(tokenHash);
    if (!token || token.ownerId !== project.ownerId) return false;
    return token.projectId === undefined || token.projectId === project.id;
  }

  // --- Live bindings (transport side) -------------------------------------

  /**
   * Bind a live tunnel to a slug. Rejects a second concurrent bind unless
   * `force` is set (owner force-takeover, §11), in which case the previous
   * connection is closed.
   */
  bind(
    slug: string,
    conn: TunnelConnection,
    opts: { wildcard?: boolean; force?: boolean } = {},
  ): Binding {
    const existing = this.live.get(slug);
    if (existing && existing.conn.connId !== conn.connId) {
      if (!opts.force) throw new SlugTakenError(slug);
      existing.conn.close();
    }
    const project = this.projectsBySlug.get(slug);
    const binding: Binding = {
      slug,
      projectId: project?.id,
      wildcard: opts.wildcard ?? project?.wildcard ?? false,
      connId: conn.connId,
      connectedAt: nowSafe(existing),
    };
    this.live.set(slug, { binding, conn });
    return binding;
  }

  /** Remove a live binding by slug (no-op if the connId no longer matches). */
  unbind(slug: string, connId?: string): void {
    const existing = this.live.get(slug);
    if (!existing) return;
    if (connId && existing.conn.connId !== connId) return;
    this.live.delete(slug);
  }

  /** Remove every live binding owned by a connection (client disconnect). */
  unbindConnection(connId: string): void {
    for (const [slug, lb] of this.live) {
      if (lb.conn.connId === connId) this.live.delete(slug);
    }
  }

  /**
   * Resolve an incoming `Host` header to a live tunnel (§7.3). Handles the
   * wildcard case (`tenant.<slug>.<base>`): the last label before the apex is
   * the slug, and the binding must have been made in wildcard mode.
   */
  resolveHost(hostHeader: string): LiveBinding | undefined {
    const host = hostHeader.split(":")[0]!.trim().toLowerCase();
    const suffix = `.${this.baseDomain}`;
    if (!host.endsWith(suffix)) {
      // Allow bare slug matches too (useful behind a local proxy / tests).
      return this.live.get(host);
    }
    const sub = host.slice(0, -suffix.length);
    if (!sub) return undefined;

    // Exact single- or multi-label match wins (non-wildcard).
    const exact = this.live.get(sub);
    if (exact) return exact;

    // Wildcard: tenant.<slug> → slug is the rightmost label of `sub`.
    const labels = sub.split(".");
    const slug = labels[labels.length - 1]!;
    const lb = this.live.get(slug);
    if (lb && lb.binding.wildcard) return lb;
    return undefined;
  }

  /** Snapshot of live bindings (for a status/debug endpoint). */
  liveBindings(): Binding[] {
    return [...this.live.values()].map((lb) => lb.binding);
  }
}

/**
 * `connectedAt` timestamp. `Date.now()` is fine at runtime; kept in a helper so
 * a takeover can preserve the original connect time if we ever want that.
 */
function nowSafe(_existing?: LiveBinding): number {
  return Date.now();
}
