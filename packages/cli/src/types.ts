/**
 * Shared types for the devperch CLI.
 *
 * These mirror the config files described in ARCHITECTURE.md §6 and §12 and the
 * dashboard contract in §10.
 */

/** `devperch.json` — committed to the repo, contains no secrets (§6). */
export interface DevperchConfig {
  slug: string;
  projectId: string;
  framework: string;
  devCommand: string;
  port: number;
  wildcard: boolean;
  edge: string;
}

/** `.devperch/credentials.json` — gitignored, per-machine (§6). */
export interface Credentials {
  token: string;
  keyId: string;
}

/**
 * Resolved identity for a `devperch dev` session. Produced by {@link loadIdentity}.
 * When no `devperch.json` exists we fall back to an anonymous slug (§6, resolution
 * order step 2).
 */
export interface Identity {
  /** Subdomain to bind, e.g. `blue-intelligence`. */
  slug: string;
  /** Stable project id (`prj_…`) — undefined in anonymous mode. */
  projectId?: string;
  framework: string;
  devCommand?: string;
  port?: number;
  wildcard: boolean;
  edge: string;
  /** Owner token proving the right to bind `slug` — undefined in anonymous mode. */
  token?: string;
  keyId?: string;
  /** Path to the SSH private key used for the reverse tunnel (§7.1). */
  keyPath: string;
  /** Absolute path to the project root (dir containing package.json/devperch.json). */
  root: string;
  /** True when running without a committed identity (§6). */
  anonymous: boolean;
}

/** Health of the reverse tunnel + HMR socket, surfaced in the dashboard (§10). */
export interface Health {
  tunnel: "connecting" | "connected" | "disconnected";
  hmr: "alive" | "dead" | "unknown";
  lastReconnect: number | null;
  reconnects: number;
}

/** One captured request/response pair in the inspect-proxy ring buffer (§5, §10). */
export interface RequestLogEntry {
  id: string;
  ts: number;
  method: string;
  url: string;
  status: number;
  ms: number;
  reqHeaders: Record<string, string | string[] | undefined>;
  contentType?: string;
}

/** Exactly what devperch injected into the project (§8, §10 "Injected state"). */
export interface InjectedState {
  allowedDevOrigins: string[];
  csp: string | null;
  env: Record<string, string>;
}

/** Payload served at `GET /api/state` and consumed by the dashboard app. */
export interface DashboardState {
  url: string;
  slug: string;
  edge: string;
  wildcard: boolean;
  anonymous: boolean;
  health: Health;
  requests: RequestLogEntry[];
  injected: InjectedState;
}
