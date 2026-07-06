# Edge deployment (self-hosting)

The devperch edge is open-source and self-hostable
([`@devperch/edge`](../packages/edge)). Run it on your own domain and point the
CLI at it with `--edge my-host.com`; you get the same persistent-URL + Next.js
wiring experience without the managed `devperch.com` service (ARCHITECTURE §7,
§13).

This guide covers the v1 SSH-bootstrap edge, wildcard TLS via Let's Encrypt
DNS-01, DNS, and a `docker-compose.yml` you can adapt.

## How the v1 edge works

The v1 edge is a **sish-style SSH multiplexer** (ARCHITECTURE §7.1). It has four
components (§7.3), all wired together by `createEdge()`:

| Component | Responsibility |
|---|---|
| [`server.ts`](../packages/edge/src/server.ts) | SSH server (`ssh2`) on port `2222`. Accepts `tcpip-forward` requests where the **requested bind address is the subdomain**, and registers a live binding. |
| [`registry.ts`](../packages/edge/src/registry.ts) | `slug ↔ projectId ↔ owner`; enforces one live binding per slug (with owner force-takeover) and resolves a `Host` header to a live tunnel, including wildcard sub-subdomains. |
| [`router.ts`](../packages/edge/src/router.ts) | Terminates `*.<domain>` TLS, resolves `Host` → tunnel, and proxies HTTP requests plus WebSocket upgrades over per-request forwarded streams. |
| [`cert-manager.ts`](../packages/edge/src/cert-manager.ts) | Serves one wildcard cert for `*.<domain>` via an SNI callback; DNS-01 issuance hook. |

A client (the CLI) opens a reverse forward — conceptually:

```bash
ssh -R my-app:80:localhost:4041  edge.my-host.com -p 2222
```

The bind address (`my-app`) becomes the subdomain; `*.my-app` enables
wildcard/multi-tenant mode. Traffic to `https://my-app.my-host.com` is then
proxied over that tunnel to the developer's local inspect-proxy.

> **The CLI dials `edge.<host>` on port 2222.** With `--edge my-host.com`, the
> reverse tunnel connects to `edge.my-host.com:2222`, while the public URL is
> `https://<slug>.my-host.com`. A single `*.my-host.com` DNS record covers both
> the SSH endpoint (`edge.my-host.com`) and every `<slug>.my-host.com` project
> subdomain. (Per-tenant `--wildcard` sub-subdomains need a deeper wildcard — see
> [DNS records](#dns-records).)

## Configuring the edge

`createEdge()` ([`index.ts`](../packages/edge/src/index.ts)) takes:

```ts
import { createEdge } from "@devperch/edge";

const edge = createEdge({
  domain: "my-host.com",   // apex; the wildcard cert covers *.my-host.com
  sshPort: 2222,           // sish convention
  httpPort: 80,            // ACME http redirect / LB backend
  httpsPort: 443,          // started only when a cert is present
  cert: {
    certPath: process.env.DEVPERCH_TLS_CERT, // PEM chain for *.my-host.com
    keyPath: process.env.DEVPERCH_TLS_KEY,
  },
  // Stable SSH host key in production (see below). Omit for an ephemeral dev key.
  hostKeys: process.env.DEVPERCH_SSH_HOST_KEY_PEM
    ? [process.env.DEVPERCH_SSH_HOST_KEY_PEM]
    : undefined,
});

await edge.start(); // SSH :2222, HTTP :80, HTTPS :443 (when a cert is present)
```

### Environment variables

The edge reads these (mirroring the [edge README](../packages/edge/README.md)):

| Variable | Purpose |
|---|---|
| `DEVPERCH_TLS_CERT` | Path to the PEM **certificate chain** for `*.<domain>`. Default `certPath` in the cert manager. |
| `DEVPERCH_TLS_KEY` | Path to the PEM **private key**. Default `keyPath` in the cert manager. |
| `DEVPERCH_SSH_HOST_KEY` | Path to a stable SSH **host key** file. If unset, the server generates an *ephemeral* RSA key each start (fine for dev; set this in production so clients don't hit host-key-changed warnings). |
| `DEVPERCH_SSH_HOST_KEY_PEM` | Alternative to the above: the host key **PEM contents**, passed directly via `hostKeys` (as in the edge README usage example). |

> **TLS is optional.** If no cert/key is configured, the edge runs **HTTP-only** —
> correct when a load balancer terminates TLS in front of it. When a cert *is*
> present, the plain HTTP listener 308-redirects to HTTPS.

## Wildcard TLS via Let's Encrypt DNS-01

A wildcard cert (`*.my-host.com`) can only be issued through the ACME **DNS-01**
challenge, which publishes a `_acme-challenge.my-host.com` TXT record — so it
needs a **DNS-provider API credential** (ARCHITECTURE §7.1; cert-manager
`Dns01Challenge`).

In v1 the in-process issuer (`CertManager.ensureWildcard()`) is a **stub**: it
either loads a cert already on disk or throws. So the supported v1 path is to
**supply the cert out-of-band** — run an ACME client as a sidecar that solves
DNS-01 and writes the PEM files to a shared volume, then have the edge read them
via `DEVPERCH_TLS_CERT` / `DEVPERCH_TLS_KEY`. (If you'd rather issue in-process,
implement `ensureWildcard()` against an ACME library and provide the `dns01` hook.)

## DNS records

Point your zone at the edge's public IP:

| Record | Type | Value | Why |
|---|---|---|---|
| `*.my-host.com` | `A` | edge public IPv4 | Routes every `<slug>.my-host.com` project subdomain and the `edge.my-host.com` SSH endpoint to the edge. |
| `*.my-host.com` | `AAAA` | edge public IPv6 | Optional, for IPv6 clients. |

For wildcard cert issuance you do **not** create `_acme-challenge` records by
hand — the ACME client manages them via your DNS provider's API. You supply a
scoped API token, e.g. a Cloudflare token with edit permission on the zone,
passed to the cert sidecar (see below).

> **Multi-tenant (`--wildcard`) needs a deeper wildcard.** A single-label DNS
> wildcard `*.my-host.com` (and a `*.my-host.com` TLS cert) matches only one label
> — it covers `blue-intelligence.my-host.com` but **not**
> `clinic-a.blue-intelligence.my-host.com`. The registry can *route* the deeper
> host, but for it to resolve and present valid TLS you also need a
> `*.blue-intelligence.my-host.com` DNS record and a matching cert. Plan for this
> if you self-host projects that use `--wildcard`.

## `docker-compose.yml`

A two-service stack: the edge, plus a cert sidecar (here [`lego`](https://go-acme.github.io/lego/))
that solves DNS-01 and writes the wildcard PEM files to a shared volume.

```yaml
services:
  edge:
    image: node:20-slim
    working_dir: /app
    # Assumes a small server.mjs that calls createEdge() (see below).
    command: ["node", "server.mjs"]
    environment:
      DEVPERCH_DOMAIN: my-host.com
      DEVPERCH_TLS_CERT: /certs/_.my-host.com.crt
      DEVPERCH_TLS_KEY: /certs/_.my-host.com.key
      DEVPERCH_SSH_HOST_KEY: /keys/ssh_host_ed25519
    ports:
      - "2222:2222"   # SSH control/tunnel (edge.my-host.com)
      - "80:80"       # HTTP (redirects to HTTPS once a cert is present)
      - "443:443"     # HTTPS (wildcard TLS)
    volumes:
      - ./app:/app:ro         # server.mjs + node_modules (or a built image)
      - certs:/certs:ro       # PEM files written by the cert sidecar
      - ./keys:/keys:ro       # stable SSH host key
    restart: unless-stopped

  certs:
    image: goacme/lego:latest
    # Cloudflare DNS-01; swap the provider + env for yours.
    environment:
      CLOUDFLARE_DNS_API_TOKEN: ${CLOUDFLARE_DNS_API_TOKEN}
    command: >
      --accept-tos
      --email you@my-host.com
      --dns cloudflare
      --domains "*.my-host.com"
      --domains "my-host.com"
      --path /certs
      run
    volumes:
      - certs:/certs
    restart: "no"

volumes:
  certs:
```

The edge entrypoint (`./app/server.mjs`) is a few lines around `createEdge()`:

```js
import { createEdge } from "@devperch/edge";

const edge = createEdge({
  domain: process.env.DEVPERCH_DOMAIN ?? "my-host.com",
  sshPort: 2222,
  httpPort: 80,
  httpsPort: 443,
  cert: {
    certPath: process.env.DEVPERCH_TLS_CERT,
    keyPath: process.env.DEVPERCH_TLS_KEY,
  },
});

await edge.start();
console.log(`devperch edge up on ${process.env.DEVPERCH_DOMAIN}`);
```

Notes:

- `lego` writes `*.my-host.com` PEM files into `/certs` (filenames vary by
  version — align `DEVPERCH_TLS_CERT` / `DEVPERCH_TLS_KEY` with what it emits).
  Run it on a renewal schedule (a cron container or the host's cron) and reload
  the edge, or call `CertManager.load()` to pick up a renewed cert.
- Generate a stable host key once (`ssh-keygen -t ed25519 -f ./keys/ssh_host_ed25519 -N ""`)
  so clients don't see host-key-changed warnings across restarts.
- Until a cert exists in `/certs`, the edge serves HTTP-only. Put it behind a
  TLS-terminating load balancer if you prefer to manage certs there.

## Pointing the CLI at your edge

Per-command with the flag:

```bash
devperch dev --edge my-host.com
# → https://<slug>.my-host.com   (tunnel dials edge.my-host.com:2222)
```

Or bake it into the project by recording `edge` in `devperch.json`:

```bash
devperch claim --edge my-host.com
```

Authentication in v1 is by SSH public key (the `.devperch/id_ed25519` keypair
`claim` generates). The default edge policy **accepts any key** and gates
persistent slugs at bind time via the registry; reservations and owner tokens are
managed programmatically against the (in-memory) registry
(`reserveProject` / `addOwner` / `addToken`). To reject unknown keys, provide an
`authorizeKey` callback to `createSshServer`. To offer `devperch login`, the edge
must also implement the device-flow API (`/api/device/code`, `/api/device/token`).

## v1 limitations

From the [edge README](../packages/edge/README.md) status section:

- **In-memory registry, single process.** The registry (slugs, live bindings,
  tokens) lives in memory in one edge process. Horizontal scale and persistence
  (the §14 data model in a real store) are a v1.1+ concern — don't run multiple
  replicas expecting shared state.
- **Ephemeral SSH host key by default.** Set `DEVPERCH_SSH_HOST_KEY` (or
  `DEVPERCH_SSH_HOST_KEY_PEM`) in production.
- **Public tunnels are public by URL.** Rate limits, a banned-subdomain list, and
  optional edge basic-auth are on the roadmap (ARCHITECTURE §16).
- **In-process wildcard issuance is a stub.** Supply the cert via the sidecar (or
  implement `CertManager.ensureWildcard()` + the `dns01` hook).
