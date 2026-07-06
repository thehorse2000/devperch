# Contributing to devperch

Thanks for helping build devperch — the `next dev` companion that gives any
local dev server a permanent, HTTPS, reachable-from-anywhere URL. This guide
covers the repo layout, dev setup, and conventions.

Please read [ARCHITECTURE.md](./ARCHITECTURE.md) first — it's the source of
truth. Section numbers (e.g. §8) are referenced throughout the code and docs.

## Monorepo layout

devperch is a [pnpm workspace](./pnpm-workspace.yaml) driven by
[Turborepo](./turbo.json). Three packages:

| Package | Path | Responsibility |
|---|---|---|
| **CLI** | [`packages/cli`](./packages/cli) | The `devperch` binary. Orchestrates `next dev` + inspect-proxy + tunnel + dashboard; Next.js wiring (§8); identity + claim (§6); the dashboard JSON API. |
| **Edge** | [`packages/edge`](./packages/edge) | The self-hostable edge (§7). Wildcard TLS, `Host` → tunnel routing, registry, sish-style SSH transport. |
| **Dashboard** | [`packages/dashboard`](./packages/dashboard) | The local dashboard (§10). A Vite + React app the CLI serves on `:4040`. |

The CLI depends on `@devperch/dashboard` (it serves the built `dist/`); the edge
and dashboard are independent.

## Dev setup

Requirements: **Node ≥ 20** and **pnpm 10** (`corepack enable` gives you the
version pinned in `package.json#packageManager`).

```bash
git clone https://github.com/devperch/devperch
cd devperch
pnpm install          # install all workspace deps
pnpm build            # turbo build — respects the ^build dependency graph
```

### Common tasks

All tasks run through Turbo from the repo root:

```bash
pnpm build            # build every package (dashboard → cli order handled by turbo)
pnpm typecheck        # type-check every package
pnpm dev              # watch mode across packages
pnpm clean            # remove build output + node_modules
```

Scope a task to one package with a filter:

```bash
pnpm --filter devperch build              # just the CLI
pnpm --filter @devperch/dashboard dev     # just the dashboard (vite on :4040)
pnpm --filter @devperch/edge typecheck    # just the edge
```

### Running the CLI locally

```bash
pnpm build                                # build cli + dashboard first
pnpm --filter @devperch/dashboard build   # ensure dist/ exists for the full UI
cd /path/to/some-next-app
node /path/to/devperch/packages/cli/dist/cli.js dev --edge <your-edge>
```

Point `--edge` at a self-hosted edge (see
[docs/edge-deployment.md](./docs/edge-deployment.md)) while developing.

## Conventions

- **TypeScript, ESM everywhere.** `"type": "module"`; NodeNext resolution in the
  CLI/edge (import specifiers end in `.js`), bundler resolution in the
  dashboard. `strict` is on — keep it green.
- **Shared config is the contract.** The dashboard's `src/types.ts` mirrors the
  CLI's `packages/cli/src/types.ts` (`GET /api/state`). Change one, change both.
- **Cite the architecture.** When code implements a spec'd behavior, reference
  the section (e.g. `// §8b — HMR over wss`). Reviewers check against it.
- **Next.js edits are managed + reversible.** Anything written to a user's
  project (`next.config.*`, `.env.local`) goes inside a
  `devperch:managed:start … devperch:managed:end` block and is restored on exit.
  Never write outside a managed block; never commit credentials.
- **Keep the transport seam clean.** v1 rides SSH; v2 is a WSS multiplexer. Code
  against the `Registry` / tunnel abstractions so the router never changes (§7).

## Before you open a PR

```bash
pnpm typecheck        # must pass
pnpm build            # must succeed
```

- Keep PRs focused; describe the change and link the relevant ARCHITECTURE.md
  section.
- Update docs under [`docs/`](./docs) when you change user-facing behavior.
- New user-facing behavior that touches a project's files must be idempotent and
  reversible.

## License

By contributing you agree your contributions are licensed under the
[MIT License](./LICENSE).
