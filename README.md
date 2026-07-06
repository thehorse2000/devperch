<div align="center">

# ⬡ devperch

**Give any local `next dev` a permanent, HTTPS, reachable-from-anywhere URL — in one command.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)

</div>

```bash
cd my-next-app
npx devperch dev
# → https://my-next-app.devperch.com   (stable, HTTPS, HMR works, opens on your phone)
# → dashboard: http://localhost:4040
```

Same URL today, tomorrow, next month, on every `git clone`. No tunnel to
re-mint, no `next.config` edit, no `-H 0.0.0.0`, no fresh URL each session.

## What it is

devperch is the **`next dev` companion**. Every tunnel (ngrok, sish, frp…)
stops at "here's your URL." The recurring tax — `allowedDevOrigins`, the
`wss://` HMR socket, the forgotten dev-server restart, the public base-URL env —
is left to you. **devperch owns that wiring.** The tunnel is a commodity
underneath it.

- **Persistent per-project URL.** A project maps to one stable subdomain,
  forever, across machines and checkouts — committed in `devperch.json`.
- **Zero-config Next.js correctness.** `allowedDevOrigins`, HMR over `wss://`,
  CSP `connect-src`, and `NEXT_PUBLIC_APP_URL` are handled automatically,
  idempotently, and reversibly.
- **Mobile / remote-first.** Real HTTPS cert, so secure-context APIs work on
  your phone even when the dev server runs on a remote box.
- **Local dashboard.** Live URL + QR, request inspection + replay, HMR socket
  health, and exactly what devperch injected — at `http://localhost:4040`.
- **Self-hostable & transport-agnostic.** Managed edge at `devperch.com`, but
  the edge is MIT and the CLI points anywhere with `--edge my-host.com`.

## How it works

```
phone ──HTTPS──▶ my-app.devperch.com ──▶ edge ──reverse tunnel──▶ inspect-proxy(:4041) ──▶ next dev(:3000)
```

The **inspect-proxy** is the trick: the tunnel terminates at the proxy, not at
Next, so every request/response — including the `/_next/webpack-hmr` WebSocket
upgrade — is observable and replayable before it reaches your app. That ring
buffer is what the dashboard reads. See [ARCHITECTURE.md](./ARCHITECTURE.md) for
the full design.

## Quickstart

```bash
# Anonymous — works immediately, nothing persisted, random slug:
cd my-next-app
npx devperch dev

# Claim it — reserve a stable slug and commit the identity:
npx devperch login       # authenticate this machine to the edge
npx devperch claim       # writes devperch.json (commit it) + .devperch/ credentials
npx devperch dev         # now https://<your-slug>.devperch.com, persistent + owned
```

New to it? Start with **[docs/getting-started.md](./docs/getting-started.md)**.

## Monorepo layout

| Package | What it is |
|---|---|
| [`packages/cli`](./packages/cli) | The `devperch` CLI — orchestrates `next dev` + inspect-proxy + tunnel + dashboard; Next.js wiring; identity/claim. |
| [`packages/edge`](./packages/edge) | The open-source, self-hostable edge — wildcard TLS, `Host` → tunnel routing, sish-style SSH transport. |
| [`packages/dashboard`](./packages/dashboard) | The local dashboard (`:4040`) — Vite + React app the CLI serves. |

Managed with [pnpm workspaces](./pnpm-workspace.yaml) + [Turborepo](./turbo.json).

## Documentation

- [Getting started](./docs/getting-started.md) — install, first run, claim flow, anonymous vs claimed.
- [CLI reference](./docs/cli-reference.md) — every command and flag.
- [Next.js integration](./docs/nextjs-integration.md) — how the `allowedDevOrigins` / HMR / env wiring works.
- [Edge deployment](./docs/edge-deployment.md) — self-host the edge with Docker Compose + wildcard certs.
- [Architecture](./ARCHITECTURE.md) — the full v1 design.
- [Contributing](./CONTRIBUTING.md) — dev setup and conventions.

## Development

```bash
pnpm install        # install all workspace deps
pnpm build          # turbo build (edge, dashboard, cli)
pnpm typecheck      # type-check everything
pnpm dev            # watch mode
```

## License

[MIT](./LICENSE) © devperch contributors.
