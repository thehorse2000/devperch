# @devperch/dashboard

The devperch **local dashboard** — a small Vite + React app served by the CLI on
`http://localhost:4040` during `devperch dev` (ARCHITECTURE.md §10).

> Part of the [devperch](../../README.md) monorepo. See
> [ARCHITECTURE.md §10](../../ARCHITECTURE.md) for the panel spec and
> [`docs/nextjs-integration.md`](../../docs/nextjs-integration.md) for what the
> "Injected state" panel reports.

## Panels

| Panel | What it shows |
|---|---|
| **URL + QR** | Big, tap-to-copy public URL with a QR to open it on your phone; wildcard / anonymous hints. |
| **Health** | Reverse-tunnel state and the HMR `wss` socket — the "why is Fast Refresh dead" answer, made visible (§8b). |
| **Requests** | Live method / path / status / latency stream from the inspect-proxy ring buffer, filterable. |
| **Replay** | Re-send a captured request to `next dev` — webhook debugging without re-triggering the provider. |
| **Injected state** | Exactly what devperch wrote: `allowedDevOrigins`, the dev-only CSP delta, and `.env.local` vars. |

## Data contract

The app is a pure client of the CLI's dashboard API (implemented in
`packages/cli/src/dashboard.ts`), which exposes the inspect-proxy ring buffer
(§5):

- `GET /api/state` → `DashboardState` (URL, health, requests, injected state) — polled every 1s.
- `POST /api/replay` `{ id }` → `{ status, ms }` — replays a captured request.

Response types are mirrored in [`src/types.ts`](./src/types.ts); keep them in
sync with `packages/cli/src/types.ts`.

In production the CLI serves the built app on `:4040`, so `/api/*` is
same-origin. If the CLI can't find a built `dist/`, it falls back to an embedded
single-file page — so building this package is optional for the CLI to run, but
recommended for the full UI.

## Develop

```bash
pnpm install
pnpm --filter @devperch/dashboard dev      # vite dev server on :4040
```

The dev server proxies `/api` to a running `devperch dev` dashboard. Because
both default to `:4040`, point the proxy at a CLI dashboard bound elsewhere via
`DEVPERCH_API_ORIGIN`:

```bash
DEVPERCH_API_ORIGIN=http://127.0.0.1:4050 pnpm --filter @devperch/dashboard dev
```

## Build

```bash
pnpm --filter @devperch/dashboard build     # tsc -b && vite build → dist/
```

The CLI resolves `@devperch/dashboard/dist` at runtime and serves it.

## Layout

```
src/
  main.tsx                 React root render
  App.tsx                  Layout + polling; owns the selected-request state
  api.ts                   fetchState() / replayRequest()
  usePolling.ts            1s polling hook, keeps last good snapshot on errors
  types.ts                 Mirror of the CLI /api/state contract
  format.ts                Status/health/time formatting helpers
  styles.css               Dark theme
  components/
    UrlPanel.tsx
    HealthPanel.tsx
    RequestsPanel.tsx
    ReplayPanel.tsx
    InjectedStatePanel.tsx
```
