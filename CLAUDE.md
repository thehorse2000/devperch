# CLAUDE.md

Project context for Claude Code working in this repo. Read
[ARCHITECTURE.md](./ARCHITECTURE.md) for the full design — it is the source of
truth and its section numbers (§6, §8, §10…) are cited throughout the code.

## What devperch is

The **`next dev` companion**. It gives a local Next.js dev server a permanent,
HTTPS, reachable-from-anywhere URL (`https://<slug>.devperch.com`) and
auto-wires every Next.js papercut: cross-origin `allowedDevOrigins`, HMR over
`wss://`, dev CSP `connect-src`, and public base-URL env. The tunnel is a
commodity; the framework wiring is the product.

## Architecture in one paragraph

`phone → https://<slug>.devperch.com → edge → reverse tunnel → local
inspect-proxy(:4041) → next dev(:3000)`. The **inspect-proxy** terminates the
tunnel (not Next), so every request/response — including the
`/_next/webpack-hmr` WebSocket upgrade — is observable and replayable. Its ring
buffer feeds the dashboard (:4040). Identity lives in committed `devperch.json`
(slug, projectId, no secrets) + gitignored `.devperch/credentials.json`. v1
transport rides SSH (sish-style `ssh -R`); v2 is a native WSS multiplexer behind
the same registry/router seam.

## Monorepo layout

pnpm workspace + Turborepo. Three packages:

- **`packages/cli`** (`devperch`) — the binary. Orchestrates the dev session,
  patches Next.js config, runs the inspect-proxy, opens the tunnel, serves the
  dashboard + its JSON API. NodeNext ESM (import specifiers end in `.js`).
  - `src/cli.ts` — cac command definitions.
  - `src/commands/*.ts` — `dev`, `claim`, `status`, `dashboard`, `login`, `whoami`, `config`.
  - `src/proxy.ts` — the inspect-proxy + ring buffer + HMR upgrade forwarding + replay.
  - `src/dashboard.ts` — serves the built `@devperch/dashboard` + `GET /api/state`, `POST /api/replay`.
  - `src/nextjs.ts` — §8 wiring: `allowedDevOrigins` (recast AST-merge), CSP, `.env.local`, restore-on-exit.
  - `src/identity.ts` — §6 identity resolution (anonymous → claimed).
  - `src/tunnel/ssh.ts` — v1 SSH reverse-forward transport.
  - `src/types.ts` — **the dashboard contract** (`DashboardState`, `RequestLogEntry`, …).
- **`packages/edge`** (`@devperch/edge`) — self-hostable edge. `registry.ts`
  (slug↔tunnel), `router.ts` (TLS + Host routing + WS), `cert-manager.ts`
  (wildcard LE DNS-01), `server.ts` (ssh2 server).
- **`packages/dashboard`** (`@devperch/dashboard`) — Vite + React app served by
  the CLI on :4040. Pure client of the CLI API; `src/types.ts` **mirrors**
  `packages/cli/src/types.ts`. Panels: `UrlPanel`, `HealthPanel`,
  `RequestsPanel`, `ReplayPanel`, `InjectedStatePanel`.

## Build / check commands

```bash
pnpm install                              # workspace deps
pnpm build                                # turbo build (dashboard → cli order)
pnpm typecheck                            # type-check all packages
pnpm dev                                  # watch mode
pnpm --filter <pkg> <task>                # scope to one package
```

Package names for `--filter`: `devperch` (cli), `@devperch/edge`,
`@devperch/dashboard`.

## Conventions

- **ARCHITECTURE.md is canonical.** Cite section numbers in comments when
  implementing spec'd behavior.
- **The `/api/state` shape is a contract** shared between `packages/cli/src/types.ts`
  and `packages/dashboard/src/types.ts`. Keep them in sync.
- **Anything written into a user's project** (`next.config.*`, `.env.local`)
  goes in a `devperch:managed:start … devperch:managed:end` block and is
  restored on exit. Idempotent + reversible. Never commit credentials;
  `.devperch/` is gitignored.
- **Transport seam:** code against the registry/tunnel abstractions so the
  router is transport-agnostic (SSH now, WSS later — §7).
- **Ports:** dashboard :4040, inspect-proxy :4041, `next dev` :3000. The
  dashboard is served same-origin by the CLI in production; `vite.config.ts`
  proxies `/api` for local UI dev.

## Known gaps (v1 bootstrap)

- `packages/edge` typecheck needs `@types/ssh2` (or `declare module 'ssh2'`) —
  `ssh2` ships no bundled types, so `packages/edge/src/server.ts` reports
  implicit-`any` under `strict`. Add the dev dependency before relying on
  `pnpm typecheck` being green across the whole workspace.
- Edge registry is in-memory / single-process; wildcard cert issuance
  (`CertManager.ensureWildcard`) is a stub. Both are v1.1+ (§7.3, edge README).
