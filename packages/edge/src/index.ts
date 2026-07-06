/**
 * `@devperch/edge` — the open-source, self-hostable edge (§7, §13).
 *
 * v1 is a **sish-style SSH multiplexer**: clients reverse-forward a chosen
 * subdomain, the {@link Registry} tracks `slug → live tunnel`, and the
 * {@link Router} terminates wildcard TLS and proxies HTTP + WebSocket traffic
 * over per-request forwarded channels. v2 swaps the SSH transport for a native
 * WSS multiplexer without changing the registry/router contract.
 */

import { CertManager, type CertManagerOptions } from "./cert-manager.js";
import { Registry } from "./registry.js";
import { createRouter, type Router } from "./router.js";
import { createSshServer, type SshServer } from "./server.js";

export { Registry, SlugTakenError } from "./registry.js";
export type {
  Owner,
  Project,
  Token,
  Binding,
  TunnelConnection,
  StreamOrigin,
  RegistryOptions,
} from "./registry.js";

export { createRouter } from "./router.js";
export type { Router, RouterOptions } from "./router.js";

export { createSshServer } from "./server.js";
export type { SshServer, SshServerOptions } from "./server.js";

export { CertManager } from "./cert-manager.js";
export type { CertManagerOptions, Dns01Challenge } from "./cert-manager.js";

export interface EdgeOptions {
  /** Apex domain the edge serves, e.g. `devperch.com`. */
  domain: string;
  /** SSH listener port (sish convention: 2222). */
  sshPort?: number;
  /** Public HTTP port. Default 80. */
  httpPort?: number;
  /** Public TLS port. Default 443 (started only when a cert is present). */
  httpsPort?: number;
  /** TLS cert/key + DNS-01 hook. */
  cert?: Omit<CertManagerOptions, "domain">;
  /** SSH host key(s); omit for an ephemeral dev key. */
  hostKeys?: Array<string | Buffer>;
}

export interface Edge {
  registry: Registry;
  certManager: CertManager;
  router: Router;
  sshServer: SshServer;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Wire the registry, cert manager, router, and SSH server into one edge. See
 * `docs/edge-deployment.md` for the container/compose deployment.
 */
export function createEdge(opts: EdgeOptions): Edge {
  const registry = new Registry({ baseDomain: opts.domain });
  const certManager = new CertManager({ domain: opts.domain, ...opts.cert });
  const router = createRouter({
    registry,
    certManager,
    httpPort: opts.httpPort,
    httpsPort: opts.httpsPort,
  });
  const sshServer = createSshServer({
    registry,
    port: opts.sshPort,
    hostKeys: opts.hostKeys,
  });

  return {
    registry,
    certManager,
    router,
    sshServer,
    start: async () => {
      await sshServer.listen();
      await router.listen();
    },
    stop: async () => {
      await router.close();
      await sshServer.close();
    },
  };
}
