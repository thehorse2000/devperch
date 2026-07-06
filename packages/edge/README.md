# @devperch/edge

The open-source, self-hostable **devperch edge** — the box that terminates
`*.devperch.com` TLS, maps a `Host` header to a live tunnel, and proxies HTTP +
WebSocket traffic to the developer's machine.

> Part of the [devperch](../../README.md) monorepo. See
> [ARCHITECTURE.md §7](../../ARCHITECTURE.md) for the full design and
> [`docs/edge-deployment.md`](../../docs/edge-deployment.md) for self-hosting.

## Two transports, one contract

devperch ships the edge in two phases. Both speak the same
`Registry` → `Router` contract, so the router and cert manager never change.

### v1 — SSH (sish-style) — **this package, today**

Rides SSH reverse-forwarding, exactly like [sish](https://github.com/antoniomika/sish):

```
ssh -R my-app:80:localhost:4041  edge.devperch.com -p 2222
```

- The **requested bind address is the subdomain** (`my-app`). `*.my-app` enables
  wildcard/multi-tenant mode.
- Auth is by SSH public key; persistent (reserved) slugs are gated by the key
  registered to that project (§11). Anonymous connections get random slugs.
- The [`CertManager`](./src/cert-manager.ts) serves one wildcard cert for
  `*.devperch.com`, obtained via Let's Encrypt **DNS-01** (the only ACME
  challenge that issues wildcards).

**Why SSH first?** Zero new wire protocol to design or debug — a real,
working tunnel with persistent subdomains and wildcard certs ships immediately
(§7.1). Every client already has an SSH implementation.

### v2 — native WSS multiplexer — **planned**

A single outbound `wss://edge.devperch.com/tunnel` control connection with HTTP
requests and WS upgrades multiplexed as stream types over it (§7.2). This drops
the SSH-client dependency (works through corporate firewalls, trivial from a
phone-tethered box) and unlocks structured auth, reconnect, and backpressure.
The `TunnelConnection` abstraction in [`registry.ts`](./src/registry.ts) is the
seam: v2 provides a different `openStream()` implementation; the router is
untouched.

## Components (§7.3)

| File | Responsibility |
|---|---|
| [`registry.ts`](./src/registry.ts) | `slug ↔ projectId ↔ owner`; one live binding per slug; `Host` → tunnel resolution (incl. wildcard). |
| [`router.ts`](./src/router.ts) | Terminates `*.<domain>` TLS; proxies HTTP + WS upgrades over per-request forwarded streams. |
| [`cert-manager.ts`](./src/cert-manager.ts) | Wildcard cert lifecycle; SNI callback; DNS-01 issuance hook (stub). |
| [`server.ts`](./src/server.ts) | SSH server (`ssh2`); accepts `tcpip-forward`, registers/removes live bindings. |

## Usage

```ts
import { createEdge } from "@devperch/edge";

const edge = createEdge({
  domain: "devperch.com",
  sshPort: 2222,
  httpPort: 80,
  httpsPort: 443,
  cert: {
    certPath: process.env.DEVPERCH_TLS_CERT, // PEM chain for *.devperch.com
    keyPath: process.env.DEVPERCH_TLS_KEY,
  },
  hostKeys: [process.env.DEVPERCH_SSH_HOST_KEY_PEM!], // stable in production
});

await edge.start();
// SSH on :2222, HTTP on :80, HTTPS on :443 (when a cert is present)
```

If no TLS certificate is configured the edge runs **HTTP-only** — correct when a
load balancer terminates TLS in front of it. Wire wildcard issuance by
implementing `CertManager.ensureWildcard()` against your DNS provider, or run the
cert sidecar from `docs/edge-deployment.md`.

## Status & limitations (v1)

- In-memory registry: a single edge process. Horizontal scale / persistence
  (the §14 data model in a real store) is a v1.1+ concern.
- SSH host key auto-generates if unset — set `DEVPERCH_SSH_HOST_KEY` in
  production so clients don't hit host-key-changed warnings.
- Public tunnels are public by URL. Rate limits, a banned-subdomain list, and
  optional edge basic-auth are on the roadmap (§16).
