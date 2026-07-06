# Next.js integration

This is the differentiator: everything a raw tunnel would make you wire by hand,
devperch does automatically — **idempotently and reversibly** (ARCHITECTURE §8).
This page is a deep dive on that layer, verified against
[`packages/cli/src/nextjs.ts`](../packages/cli/src/nextjs.ts) and
[`packages/cli/src/proxy.ts`](../packages/cli/src/proxy.ts).

Every edit devperch makes goes into a **managed block** delimited by these exact
comments (`MANAGED_START` / `MANAGED_END`):

```text
devperch:managed:start — do not edit; restored on exit
…
devperch:managed:end
```

Before touching a file, devperch records the pristine contents in
`.devperch/undo.json`, so it can restore your project exactly — even after a
crash (see [Restore](#restore-on-exit)).

## a) `allowedDevOrigins` in `next.config.*`

Next 15.2+ blocks cross-origin dev requests; behind a subdomain that means broken
assets and dead HMR unless the host is allow-listed. devperch AST-merges
`allowedDevOrigins` into your config using [`recast`](https://github.com/benjamn/recast)
so formatting is preserved.

**Origins allow-listed** (`originsFor`): just the host normally, and the host plus
its wildcard in `--wildcard` mode:

- non-wildcard: `["blue-intelligence.devperch.com"]`
- wildcard: `["blue-intelligence.devperch.com", "*.blue-intelligence.devperch.com"]`

**The managed block** (the §8a example) — the property is inserted into your
exported config object with the delimiters as leading/trailing comments:

```js
// devperch:managed:start — do not edit; restored on exit
allowedDevOrigins: ["blue-intelligence.devperch.com", "*.blue-intelligence.devperch.com"],
// devperch:managed:end
```

### How the merge finds your config

`mergeAllowedDevOrigins()` parses the file (TypeScript-aware parser) and locates
the exported config object literal, handling:

- `export default { … }`
- `export default nextConfig` (a `const` object declared above)
- `module.exports = { … }`
- `module.exports = nextConfig`

Any existing `allowedDevOrigins` property is dropped first, so re-running `dev` is
**idempotent** (it never stacks duplicates). devperch searches these candidate
filenames, in order: `next.config.ts`, `.mts`, `.mjs`, `.js`, `.cjs`, `.cts`.

### No config file

If there's no config at all, devperch creates a minimal ESM `next.config.mjs`
entirely inside a managed block (deleted on restore):

```js
// devperch:managed:start — do not edit; restored on exit
/** @type {import('next').NextConfig} */
const nextConfig = { allowedDevOrigins: ["my-app.devperch.com"] };
export default nextConfig;
// devperch:managed:end
```

### Wrapper-config fallback

If the config shape can't be merged (no reachable object literal), devperch falls
back to a **wrapper**: it moves your original aside to
`next.config.devperch-orig.<ext>` and writes a wrapper at the original path that
imports and spreads your config, adding `allowedDevOrigins`. ESM vs. CommonJS is
chosen from the extension and `package.json` `type`:

```js
// ESM (.mjs / .ts / .mts / ESM .js)
// devperch:managed:start — do not edit; restored on exit
import userConfig from "./next.config.devperch-orig";
const merged = { ...userConfig, allowedDevOrigins: ["blue-intelligence.devperch.com"] };
export default merged;
// devperch:managed:end
```

```js
// CommonJS (.cjs / CommonJS .js)
// devperch:managed:start — do not edit; restored on exit
const userConfig = require("./next.config.devperch-orig.js");
module.exports = { ...userConfig, allowedDevOrigins: ["blue-intelligence.devperch.com"] };
// devperch:managed:end
```

The moved-aside backup is tracked in the undo set and removed on restore, so the
wrapper path is fully reversible too.

## b) HMR over `wss://`

The `/_next/webpack-hmr` WebSocket must survive the tunnel or Fast Refresh dies
silently. The **inspect-proxy** (`proxy.ts`) is where the tunnel terminates, and
it explicitly handles the upgrade:

- `server.on("upgrade", …)` forwards the `Upgrade` request to `next dev`. Requests
  whose path starts with `/_next/webpack-hmr` are recognized as HMR.
- It preserves origin correctness (ARCHITECTURE §11): `changeOrigin: false` keeps
  the `Host`, `xfwd: true` adds `X-Forwarded-For` / `-Proto` / `-Host`, and it
  sets `X-Forwarded-Host` to the public host — so Next sees the real public origin.
- It **tracks HMR socket health**: the count of live HMR connections drives
  `hmr = "alive" | "dead" | "unknown"`, which the dashboard renders as a live
  green/red indicator (§8b, §10) and `devperch status` reports. A broken Fast
  Refresh becomes visible instead of a mystery.

> **Dev-only CSP — status.** ARCHITECTURE §8b specifies that when the app sets a
> Content-Security-Policy, devperch adds `wss://<host>` to `connect-src` **in
> development only**. In the current code this is **not yet wired**:
> `readInjectedState()` reports `csp: null` with a note that the CSP delta lands
> with the proxy's CSP rewrite. The HMR upgrade forwarding and health tracking
> above *are* implemented; the CSP rewrite is the planned remaining piece. If your
> app sets a strict CSP today, add `connect-src wss://<host>` yourself for dev.

## c) Public base-URL env

devperch writes your stable public URL into `.env.local`'s managed block
(`writeEnv`), stripping any previous block first so it stays idempotent:

```dotenv
# devperch:managed:start — do not edit; restored on exit
DEVPERCH_URL=https://blue-intelligence.devperch.com
NEXT_PUBLIC_APP_URL=https://blue-intelligence.devperch.com
# devperch:managed:end
```

Because the URL never changes once claimed, OAuth callbacks and webhooks
(Stripe, Telnyx, WhatsApp, …) resolve to a stable address you register once.
`.env.local` is gitignored by Next convention, so no secrets are committed
(§8c, §11).

## d) Restart sequencing

Config changes need a dev-server restart to take effect, so devperch **owns** the
`next dev` process and sequences the work (§8d). From
[`commands/dev.ts`](../packages/cli/src/commands/dev.ts):

1. **Patch `next.config.*`** (`allowedDevOrigins`) and **write `.env.local`** —
   *before* starting Next.
2. **Start the inspect-proxy** on `:4041` (tunnel target).
3. **Start `next dev`** on the local port, owned by devperch.
4. **Bring the reverse tunnel up**, binding your slug on the edge.

Wiring the config before Next boots is what removes the "why isn't my change
applied?" forgotten-restart papercut.

## Wildcard multi-tenant origins

With `--wildcard` (ARCHITECTURE §6), the edge maps
`*.<slug>.<edge>` to your tunnel so per-tenant subdomains
(`clinic-a.blue-intelligence.devperch.com`) resolve in dev. devperch then
allow-lists **both** the host and its wildcard in `allowedDevOrigins`
(`["blue-intelligence.devperch.com", "*.blue-intelligence.devperch.com"]`), so HMR
doesn't break when you switch between tenant subdomains — the exact `*.localhost`
failure mode that otherwise eats an afternoon.

## Restore on exit

`restore()` is the safety net. It uses the **persisted** `.devperch/undo.json` as
the source of truth (merged with the in-memory undo set), so it works even across
process restarts or crashes:

- Files that existed are rewritten with their pristine contents.
- Files devperch created (a fresh `next.config.mjs`, `.env.local`) are deleted.
- Wrapper backups (`next.config.devperch-orig.*`) are removed.
- `.devperch/undo.json` is deleted once restore completes.

## Seeing what was injected

For transparency (§10 "Injected state"), `readInjectedState()` reports exactly
what devperch put in place — the `allowedDevOrigins` it manages, the env vars in
`.env.local`'s managed block, and the CSP delta (currently `null`; see §b). This
is surfaced by [`devperch status`](./cli-reference.md#devperch-status) and the
dashboard.
