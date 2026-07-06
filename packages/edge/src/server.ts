import crypto from "node:crypto";
import fs from "node:fs";
import type { Duplex } from "node:stream";

import { Server, type Connection } from "ssh2";

import { Registry, SlugTakenError, type StreamOrigin, type TunnelConnection } from "./registry.js";

/**
 * §7.1 — v1 transport: a **sish-style SSH server**. Clients open a reverse
 * forward (`ssh -R <slug>:80:localhost:<proxyPort>`); the requested bind address
 * *is* the subdomain. We accept the `tcpip-forward` global request, register a
 * live {@link TunnelConnection} in the {@link Registry}, and later open
 * `forwarded-tcpip` channels back to the client for each incoming HTTP request
 * (that plumbing is driven by the router).
 *
 * §7.2 will replace this with a native WSS multiplexer without changing the
 * registry/router contract.
 */

export interface SshServerOptions {
  registry: Registry;
  /** Port to listen on (sish convention: 2222). */
  port?: number;
  /** Bind host. Defaults to `0.0.0.0`. */
  host?: string;
  /**
   * SSH host key(s). If omitted we load `DEVPERCH_SSH_HOST_KEY` from disk, or
   * generate an **ephemeral** RSA key (fine for local/dev; set a stable key in
   * production so clients don't see host-key-changed warnings).
   */
  hostKeys?: Array<string | Buffer>;
  /**
   * Authorize a presented public key. Return the key's SHA-256 fingerprint to
   * accept, or `false` to reject. Default: accept any key (permissive v1) and
   * gate persistent slugs at bind time via the registry.
   */
  authorizeKey?: (fingerprint: string, keyType: string) => boolean;
}

export interface SshServer {
  server: Server;
  listen(): Promise<{ host: string; port: number }>;
  close(): Promise<void>;
}

const HOST_KEY_ENV = "DEVPERCH_SSH_HOST_KEY";

export function createSshServer(opts: SshServerOptions): SshServer {
  const { registry } = opts;
  const port = opts.port ?? 2222;
  const host = opts.host ?? "0.0.0.0";
  const hostKeys = opts.hostKeys ?? [loadOrGenerateHostKey()];

  const server = new Server({ hostKeys }, (client: Connection) => {
    const connId = crypto.randomUUID();
    let fingerprint: string | undefined;
    /** Slugs this connection currently binds — cleaned up on disconnect. */
    const boundSlugs = new Set<string>();

    client.on("authentication", (ctx) => {
      if (ctx.method === "publickey") {
        const fp = fingerprintOf(ctx.key.data);
        const ok = opts.authorizeKey ? opts.authorizeKey(fp, ctx.key.algo) : true;
        if (!ok) return ctx.reject();
        fingerprint = fp;
        return ctx.accept();
      }
      // Anonymous tunnels are allowed (§11); they only ever get random slugs.
      if (ctx.method === "none") return ctx.accept();
      return ctx.reject(["publickey", "none"]);
    });

    client.on("ready", () => {
      // Reverse-forward requests carry the desired subdomain as `bindAddr`.
      client.on("request", (accept, reject, name, info) => {
        if (name === "tcpip-forward") {
          const slug = normalizeSlug((info as { bindAddr: string }).bindAddr);
          const wildcard = slug.startsWith("*.");
          const cleanSlug = wildcard ? slug.slice(2) : slug;

          if (!registry.mayBind(cleanSlug, fingerprint)) {
            return reject?.();
          }

          const conn = makeTunnelConnection(connId, client);
          try {
            registry.bind(cleanSlug, conn, { wildcard });
          } catch (err) {
            if (err instanceof SlugTakenError) return reject?.();
            throw err;
          }
          boundSlugs.add(cleanSlug);
          return accept?.();
        }

        if (name === "cancel-tcpip-forward") {
          const slug = normalizeSlug((info as { bindAddr: string }).bindAddr).replace(/^\*\./, "");
          registry.unbind(slug, connId);
          boundSlugs.delete(slug);
          return accept?.();
        }

        return reject?.();
      });

      // We never open a shell/exec; reject session channels politely.
      client.on("session", (acceptSession) => {
        void acceptSession; // ignored — forwarding-only server
      });
    });

    const teardown = (): void => {
      for (const slug of boundSlugs) registry.unbind(slug, connId);
      registry.unbindConnection(connId);
      boundSlugs.clear();
    };
    client.on("close", teardown);
    client.on("end", teardown);
    client.on("error", teardown);
  });

  return {
    server,
    listen: () =>
      new Promise((resolve) => {
        server.listen(port, host, () => resolve({ host, port }));
      }),
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

/** Build the transport-agnostic handle the registry/router use. */
function makeTunnelConnection(connId: string, client: Connection): TunnelConnection {
  return {
    connId,
    openStream: (origin: StreamOrigin): Promise<Duplex> =>
      new Promise((resolve, reject) => {
        // Server → client `forwarded-tcpip` channel. The client end is wired to
        // its local inspect-proxy, so this duplex carries one HTTP connection.
        client.forwardOut(
          "", // bound address (echoed back to the client; unused)
          80,
          origin.srcIp,
          origin.srcPort,
          (err, channel) => {
            if (err) return reject(err);
            resolve(channel as unknown as Duplex);
          },
        );
      }),
    close: () => client.end(),
  };
}

// ---------------------------------------------------------------------------

/** SHA-256 fingerprint of a public key blob, hex-encoded. */
function fingerprintOf(keyData: Buffer): string {
  return crypto.createHash("sha256").update(keyData).digest("hex");
}

/** sish treats the requested bind address as the subdomain; normalize it. */
function normalizeSlug(bindAddr: string): string {
  return (bindAddr || "").trim().toLowerCase();
}

/**
 * Load a stable host key from `DEVPERCH_SSH_HOST_KEY`, or generate an ephemeral
 * RSA key. RSA (PKCS#1 PEM) is chosen for the widest client compatibility.
 */
function loadOrGenerateHostKey(): string | Buffer {
  const path = process.env[HOST_KEY_ENV];
  if (path && fs.existsSync(path)) return fs.readFileSync(path);
  const { privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "pkcs1", format: "pem" },
  });
  return privateKey;
}
