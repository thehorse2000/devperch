# devperch — v1 Architecture

> Give any local `next dev` a **permanent, HTTPS, reachable-from-anywhere URL** — `https://<project>.devperch.com` — with every Next.js papercut (cross-origin, HMR-over-WebSocket, env) wired for you, in one command. Convex-dev ergonomics for your frontend.

**Status:** draft v1 · **Package:** `devperch` (npm name confirmed free) · **License:** MIT (core), see §13
**Domain:** `devperch.com` — no site/brand collision found; confirm registration via RDAP before purchase.

---

## 1. The one-liner

```bash
cd my-next-app
npx devperch dev
# → https://my-next-app.devperch.com  (stable, HTTPS, HMR works, opens on your phone)
# → dashboard: http://localhost:4040
```

Same URL today, tomorrow, next month, on every `git clone`. No tunnel to re-mint, no `next.config` edit, no `-H 0.0.0.0`, no fresh URL each session.

## 2. Goals / Non-goals

**Goals**
- **Persistent per-project URL.** A project maps to one stable subdomain, forever, across machines and checkouts.
- **Zero-config Next.js correctness.** `allowedDevOrigins`, HMR WebSocket over `wss://`, CSP `connect-src`, and public base-URL env are handled automatically.
- **Mobile / remote-first.** Works when the dev server runs on a remote box and you're on a phone. HTTPS with a real cert (secure-context APIs work).
- **One command.** `devperch dev` wraps `next dev`. Nothing else required.
- **Local dashboard.** Live URL, request inspection + replay, HMR socket health, injected env, QR.
- **Self-hostable & transport-agnostic.** Managed edge at `devperch.com`, but the edge is open-source and the client can point at any edge.

**Non-goals (v1)**
- Not a deploy platform. devperch exposes your *live dev server*; it is not Vercel/Coolify. (Preview-deploy parity is a separate tool.)
- Not a general PaaS/runtime like Lakebed or Convex. No DB, no auth, no functions — it only moves traffic + wires the framework.
- No non-HTTP protocols in v1 (no raw TCP/UDP). HTTP(S) + WebSocket only.
- No team/org management in v1 (single owner per project).

## 3. North-star ergonomics (what we're copying)

The "magic" of `convex dev` / `lakebed dev` decomposes into three properties. devperch must deliver all three:

| Property | Convex / Lakebed does it via | devperch equivalent |
|---|---|---|
| **Stable identity per project** | `convex.json` / `lakebed.json` committed with a deploy id | `devperch.json` committed with `slug` + `projectId` |
| **Frictionless onboarding** | anonymous deploy first, `claim` later | anonymous random subdomain first, `claim` to make it persistent+owned |
| **Inspect without leaving the loop** | `lakebed logs` / `db dump` / `inspect` | `devperch dashboard` (request inspector, HMR health) |

Borrowed specifics:
- **Committed identity, secret out-of-band.** Lakebed commits `lakebed.json` (`deployId` only) and keeps the claim token in gitignored `.lakebed/`. devperch mirrors this exactly (§6).
- **Anonymous-first.** You get a working URL before any account exists; claiming upgrades it to persistent + owned.

## 4. Prior art — what we borrow, what we do differently

| Project | Model | Borrow | Why not just use it |
|---|---|---|---|
| **ngrok** | proprietary edge + client, inspector at `:4040` | request-inspection dashboard, replay, custom subdomains | closed-source; persistent subdomains are paid; no framework wiring |
| **sish** | SSH reverse-forward → custom-subdomain multiplexer, wildcard LE certs | **persistent subdomain via key binding; wildcard TLS; WS support** — our v1 edge bootstrap | generic; no Next.js wiring, no per-project identity, no dashboard |
| **frp** | client/server, own protocol, config files | multiplexed control/data channel design | config-file heavy; not framework-aware |
| **boringproxy** | no config files, WebUI + REST API | no-config philosophy, REST-controllable edge | no framework wiring |
| **portr** | tunnel + request inspection/replay admin | inspector + replay UX | not Next-aware |
| **Lakebed / Convex** | full runtime + hosted deploy | **identity file, anonymous→claim, inspect commands** | they're runtimes; we only tunnel + wire |

**The wedge nobody occupies:** every tunnel above stops at "here's your URL." The recurring tax — `allowedDevOrigins`, the `wss://` HMR socket, the forgotten dev-server restart — is left to the developer. devperch *owns that wiring*. That's the reason to exist; the tunnel is a commodity underneath it.

## 5. System overview

```mermaid
flowchart LR
  phone["Phone / any device"] -->|"HTTPS<br/>my-app.devperch.com"| edge

  subgraph cloud["devperch.com edge (open-source, self-hostable)"]
    edge["Edge router<br/>wildcard TLS *.devperch.com<br/>subdomain → tunnel map"]
    reg["Registry<br/>slug ↔ projectId ↔ owner token"]
    edge --- reg
  end

  edge <-->|"persistent reverse tunnel<br/>(v1: ssh -R · v2: WSS mux)"| cli

  subgraph dev["Your machine (local or remote)"]
    cli["devperch CLI"]
    proxy["Local inspect-proxy :4041"]
    next["next dev :3000 (HMR)"]
    dash["Dashboard :4040"]
    cli --> proxy --> next
    cli --> dash
    proxy -.->|request log ring buffer| dash
  end
```

**Request path:** `phone → https://my-app.devperch.com → edge → reverse tunnel → local inspect-proxy(:4041) → next dev(:3000)`.
The **inspect-proxy** is the trick that makes the dashboard real: the tunnel terminates at the proxy (not directly at Next), so every request/response — including the `/_next/webpack-hmr` WebSocket upgrade — is observable and replayable before it hits Next.

## 6. Persistent identity model (the crux)

Two files, mirroring the Convex/Lakebed split:

**`devperch.json`** — committed to the repo. Contains no secrets. This is what makes the URL survive `git clone`:
```json
{
  "slug": "blue-intelligence",
  "projectId": "prj_9f2a7c1e",
  "framework": "next",
  "devCommand": "next dev",
  "port": 3000,
  "wildcard": false,
  "edge": "devperch.com"
}
```

**`.devperch/credentials.json`** — gitignored, per-machine. The owner token proving you may bind this slug:
```json
{ "token": "dvp_live_3b9c…", "keyId": "key_a1b2" }
```

**Resolution order for the subdomain**, on `devperch dev`:
1. If `devperch.json` exists → request its `slug` from the edge, authenticating with the local token.
2. If no `devperch.json` → **anonymous mode**: edge assigns a random slug (`brave-catfish-98.devperch.com`), URL works immediately, nothing persisted.
3. `devperch claim` → creates/uploads `projectId`, reserves `slug`, writes `devperch.json` (commit it) + local credentials. Now persistent + owned.

**Slug derivation (anonymous → suggested):** `slugify(package.json#name)` then collision-suffix (`my-app`, `my-app-2`). The reserved slug is bound to `projectId`, and `projectId` is owned by a token/keypair. A different person cloning the repo gets the same URL **only** if they hold a token authorized for that `projectId` (see §11) — otherwise they fall back to anonymous. This is the correct security boundary: the repo declares the identity, the token grants the right to bind it.

> **Multi-tenant dev (first-class, because you need it for Blue Intelligence):** set `"wildcard": true` and the edge maps `*.blue-intelligence.devperch.com` to your tunnel, so per-tenant subdomains (`clinic-a.blue-intelligence.devperch.com`) resolve in dev. The Next.js wiring (§8) then allow-lists the wildcard origin so HMR doesn't break on tenant subdomains — the exact `*.localhost` failure mode that otherwise eats an afternoon.

## 7. Transport & edge

### 7.1 v1 bootstrap — ride SSH remote-forwarding (ship a working CLI now)
The edge is a **sish**-style SSH multiplexer. The CLI shells out to `ssh -R`, binding the persistent subdomain:
```
ssh -R blue-intelligence:80:localhost:4041  edge.devperch.com -p 2222
```
- Persistent subdomain = the chosen slug (sish supports non-random chosen subdomains, gated by the presented key).
- Auth = the project keypair in `.devperch/` registered to the edge (`authorized_keys`-style, hot-reloaded).
- Wildcard TLS on `*.devperch.com` via Let's Encrypt DNS-01 (sish ships this pattern).
- **Zero new backend code to get a real, working tunnel with persistent subdomains + wildcard certs.**

### 7.2 v2 target — native WSS multiplexer
Replace SSH with a single outbound **WSS control channel** (works through corporate firewalls, no SSH client dependency, pure JS, trivial from a phone-tethered remote box):
- One `wss://edge.devperch.com/tunnel` control connection, token-authenticated.
- Multiplexed data streams framed over the same connection (HTTP requests and WS upgrades as stream types).
- Edge holds `slug → live tunnel` in the registry; routes `Host` header → tunnel → stream.
- Rationale for the phased approach: §7.1 gets adoption and a real product this month; §7.2 removes the SSH dependency and unlocks native request inspection, structured auth, and reconnect/backpressure control.

### 7.3 Edge components
- **Router:** terminates `*.devperch.com` TLS, resolves `Host` → tunnel, proxies HTTP + upgrades WS.
- **Registry:** `slug ↔ projectId ↔ owner`; enforces one live binding per slug; handles claim/reservation.
- **Cert manager:** wildcard cert lifecycle (LE DNS-01).

## 8. Next.js integration layer (the differentiator)

Everything here is what a raw tunnel makes you do by hand. devperch does it automatically, **idempotently, and reversibly**.

**a) `allowedDevOrigins`.** Next 15.2+ blocks cross-origin dev requests; behind a subdomain that means broken assets + dead HMR unless the host is allow-listed. devperch AST-merges the assigned host into `next.config.*` inside a managed, restore-on-exit block:
```js
// devperch:managed:start — do not edit; restored on exit
allowedDevOrigins: ["blue-intelligence.devperch.com", "*.blue-intelligence.devperch.com"],
// devperch:managed:end
```
Uses `recast` to preserve formatting; if the config shape is un-mergeable it falls back to a generated wrapper config that imports and spreads the user's. (Tracking the upstream `--allowedDevOrigins` CLI-flag proposal; if merged, we switch to the flag and stop touching the file.)

**b) HMR over `wss://`.** The `/_next/webpack-hmr` WebSocket must survive the tunnel. The inspect-proxy explicitly forwards `Upgrade` requests; if the app sets a CSP, devperch adds `wss://<host>` to `connect-src` **in development only**. Dashboard shows a live green/red for the HMR socket so a break is visible, not a mystery.

**c) Public base URL env.** Writes to `.env.local` (managed block):
```
DEVPERCH_URL=https://blue-intelligence.devperch.com
NEXT_PUBLIC_APP_URL=https://blue-intelligence.devperch.com
```
So OAuth callbacks, WhatsApp/Telnyx/Stripe webhooks, and absolute URLs resolve to the stable public URL — and because the URL never changes, you register those callbacks once.

**d) Restart awareness.** Because config changes need a dev-server restart to take effect, devperch owns the `next dev` process and sequences: patch config → start Next → tunnel up. No "why isn't my change applied" from a forgotten restart.

## 9. CLI surface

```
devperch dev            Start next dev + tunnel + dashboard (the 99% command)
devperch claim          Reserve this project's slug, write devperch.json (+ credentials)
devperch status         Show current URL, tunnel + HMR health, injected env
devperch dashboard      Open the local dashboard (auto-opens during dev)
devperch login          Authenticate this machine to the edge (device flow)
devperch whoami         Show current identity / owned projects
devperch config         Print resolved config (slug, port, edge, wildcard)

Flags (dev): --port <n>  --wildcard  --no-dashboard  --edge <host>  --command "<cmd>"
```

### 9.1 Working CLI skeleton (v1, SSH-bootstrap)

`package.json`
```json
{
  "name": "devperch",
  "version": "0.1.0",
  "type": "module",
  "bin": { "devperch": "./dist/cli.js" },
  "dependencies": {
    "cac": "^6.7.14", "execa": "^9.0.0", "ws": "^8.17.0",
    "qrcode-terminal": "^0.12.0", "recast": "^0.23.0", "get-port": "^7.1.0"
  }
}
```

`src/cli.ts`
```ts
import { cac } from "cac";
import { runDev } from "./commands/dev.js";
import { claim } from "./commands/claim.js";
import { status } from "./commands/status.js";

const cli = cac("devperch");

cli.command("dev", "Start next dev + tunnel + dashboard")
  .option("--port <port>", "Local dev port")
  .option("--wildcard", "Map *.<slug>.devperch.com for multi-tenant dev")
  .option("--no-dashboard", "Disable the local dashboard")
  .option("--edge <host>", "Edge host", { default: "devperch.com" })
  .option("--command <cmd>", "Dev command override")
  .action(runDev);

cli.command("claim", "Reserve this project's slug and persist identity").action(claim);
cli.command("status", "Show URL and tunnel/HMR health").action(status);

cli.help();
cli.parse();
```

`src/commands/dev.ts` — the core orchestration
```ts
import { execa } from "execa";
import getPort from "get-port";
import qrcode from "qrcode-terminal";
import { loadIdentity } from "../identity.js";      // reads devperch.json + .devperch/credentials.json
import { patchNextConfig, writeEnv, restore } from "../nextjs.js"; // §8, reversible
import { startInspectProxy } from "../proxy.js";     // :4041 → next, records for dashboard
import { startDashboard } from "../dashboard.js";     // :4040
import { openSshTunnel } from "../tunnel/ssh.js";     // v1 transport (swap for wss in v2)

export async function runDev(opts: {
  port?: string; wildcard?: boolean; dashboard?: boolean; edge: string; command?: string;
}) {
  const id = await loadIdentity({ edge: opts.edge });   // anonymous if no devperch.json
  const devPort = Number(opts.port ?? id.port ?? 3000);
  const proxyPort = await getPort({ port: 4041 });
  const url = `https://${id.slug}.${opts.edge}`;

  // 1) Wire Next.js BEFORE starting it (idempotent + restored on exit)
  const undo = await patchNextConfig({ host: `${id.slug}.${opts.edge}`, wildcard: !!opts.wildcard });
  await writeEnv({ DEVPERCH_URL: url, NEXT_PUBLIC_APP_URL: url });

  // 2) Local inspect-proxy: tunnel terminates here, forwards to Next (incl. HMR upgrade)
  const proxy = await startInspectProxy({ listen: proxyPort, target: devPort });

  // 3) Start next dev owned by us (so restart sequencing is correct)
  const devCmd = (opts.command ?? id.devCommand ?? "next dev").split(" ");
  const next = execa(devCmd[0], [...devCmd.slice(1), "-p", String(devPort)], { stdio: "inherit" });

  // 4) Persistent reverse tunnel: <slug>[.wildcard] → local proxy
  const tunnel = await openSshTunnel({
    edge: opts.edge, slug: id.slug, wildcard: !!opts.wildcard,
    remotePort: 80, localPort: proxyPort, key: id.keyPath,
  });

  // 5) Dashboard + surface the URL
  if (opts.dashboard !== false) await startDashboard({ listen: 4040, proxy, tunnel, url });
  console.log(`\n  ⬡ devperch  ${url}\n  ⬡ dashboard http://localhost:4040\n`);
  qrcode.generate(url, { small: true });

  const cleanup = async () => { await restore(undo); tunnel.close(); proxy.close(); next.kill(); process.exit(0); };
  process.on("SIGINT", cleanup); process.on("SIGTERM", cleanup);
}
```

`src/tunnel/ssh.ts` — v1 transport (thin wrapper; replaced by WSS mux in v2)
```ts
import { execa, type ResultPromise } from "execa";

export async function openSshTunnel(o: {
  edge: string; slug: string; wildcard: boolean; remotePort: number; localPort: number; key: string;
}) {
  // sish-style remote binding: <slug> chooses the persistent subdomain, gated by our key
  const bind = `${o.wildcard ? "*." : ""}${o.slug}:${o.remotePort}:localhost:${o.localPort}`;
  const proc: ResultPromise = execa("ssh", [
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", "ServerAliveInterval=15",
    "-i", o.key,
    "-R", bind,
    "-p", "2222",
    `edge.${o.edge}`,
  ], { stdio: ["ignore", "pipe", "pipe"] });
  // (auto-reconnect wrapper omitted for brevity)
  return { proc, close: () => proc.kill() };
}
```

`src/proxy.ts` — inspect-proxy that also bridges the HMR WebSocket (sketch)
```ts
import http from "node:http";
import httpProxy from "http-proxy"; // or hand-rolled; must forward "upgrade" for HMR
export async function startInspectProxy({ listen, target }: { listen: number; target: number }) {
  const log: any[] = []; // ring buffer for the dashboard
  const proxy = httpProxy.createProxyServer({ target: `http://localhost:${target}`, ws: true });
  const server = http.createServer((req, res) => {
    const started = Date.now();
    res.on("finish", () => log.push({ method: req.method, url: req.url, status: res.statusCode, ms: Date.now() - started }));
    proxy.web(req, res);
  });
  server.on("upgrade", (req, socket, head) => proxy.ws(req, socket, head)); // /_next/webpack-hmr
  await new Promise<void>((r) => server.listen(listen, r));
  return { server, log, close: () => server.close() };
}
```

*(`identity.ts`, `nextjs.ts`, `dashboard.ts` implement §6/§8/§10 respectively.)*

## 10. Local dashboard (`:4040`)

A single local page (Next.js audience → ship it as a small Vite/React or even static HTML app served by the CLI). Reads from the inspect-proxy ring buffer. Panels:
- **URL + QR** — big, tap-to-copy; wildcard hint if enabled.
- **Health** — tunnel connected? HMR `wss` socket alive? last reconnect? (this is the "why is Fast Refresh dead" answer, made visible).
- **Requests** — live method/path/status/latency stream (ngrok-inspector style), filterable.
- **Replay** — re-send a captured request to Next (portr-style) — invaluable for webhook debugging without re-triggering the provider.
- **Injected state** — exactly what devperch wrote: `allowedDevOrigins`, CSP delta, env vars. Transparency = trust.

## 11. Auth & security model

- **Project keypair / token** in `.devperch/` (gitignored). Registered to the edge; authorizes binding a specific `slug`/`projectId`.
- **One live binding per slug.** Edge rejects a second concurrent bind; owner can force-takeover.
- **Anonymous tunnels** get random slugs, no persistence, optional rate limits.
- **Claiming** requires `devperch login` (device flow) — links `projectId` to an owner identity.
- **Public exposure is explicit.** The tunnel is public by URL (like ngrok). v1.1: optional edge-level basic-auth / allowlist for private preview.
- **Cookie/origin correctness:** the inspect-proxy preserves `Host`/`X-Forwarded-*` so Next sees the public host; wildcard mode isolates tenant subdomains as distinct origins.
- **Secret hygiene:** devperch only ever writes managed blocks in `.env.local` (already gitignored by CRA/Next convention) and never commits credentials.

## 12. Config reference (summary)

| File | Committed? | Purpose |
|---|---|---|
| `devperch.json` | ✅ yes | project identity: `slug`, `projectId`, `port`, `wildcard`, `edge` |
| `.devperch/credentials.json` | ❌ no (gitignore) | owner token / key id |
| `.env.local` (managed block) | ❌ no | `DEVPERCH_URL`, `NEXT_PUBLIC_APP_URL` |
| `next.config.*` (managed block) | ✅ yes | `allowedDevOrigins` (+ dev CSP) — restored on exit |

`devperch init` adds `.devperch/` to `.gitignore` automatically.

## 13. Open-source & self-hosting

- **Core CLI + edge = MIT, monorepo.** `packages/cli`, `packages/edge`, `packages/dashboard`.
- **Managed edge** at `devperch.com` for zero-setup; `--edge my-host.com` points the same CLI at a self-hosted edge.
- **Self-host = one container.** Ship a `docker compose` (edge + wildcard-cert sidecar), mirroring sish's deploy so `*.yourdomain.com` works out of the box.
- Committed `devperch.json` is the open-source unlock: a contributor clones, runs `npx devperch dev`, and (anonymously) gets a working HTTPS dev URL with all Next wiring — no account, no setup. This is the "clone → one command → it works" property from Convex/Lakebed.

## 14. Server-side data model (minimal)

```
Project    { id, slug, ownerId, wildcard, createdAt }
Owner      { id, handle, createdAt }
Token      { id, ownerId, projectId?, hash, name, createdAt, lastUsedAt }
Binding    { slug, projectId, connId, connectedAt }   // live, ephemeral
```
Slug reservation = a `Project` row; a live tunnel = a `Binding`. That's the whole persistence story.

## 15. Roadmap

**v1 (this milestone)**
- SSH-bootstrap edge (§7.1) + wildcard TLS; `dev`, `claim`, `status`, `dashboard`, `login`.
- Next.js wiring (§8) idempotent + reversible; inspect-proxy + dashboard with request log & HMR health.
- `devperch.json` identity + anonymous→claim.

**v1.1**
- Request replay; optional edge basic-auth/allowlist for private previews; auto-reconnect polish.

**v2**
- Native WSS multiplexer (§7.2) — drop the SSH dependency; structured auth; backpressure.
- Framework adapters behind a driver interface (Vite, Astro, Remix) — keep the core framework-neutral.
- Team ownership / shared projects.

## 16. Open questions / risks

1. **Vercel absorbs the papercut.** There's an open proposal for an `--allowedDevOrigins` CLI flag. If it lands, part (a) of §8 gets easier — but the *tunnel + persistent URL + HMR/CSP + dashboard* bundle remains the product. Frame devperch as the `next dev` companion, not a config patcher.
2. **`next.config` patching is invasive.** Mitigation: managed block + `recast` + restore-on-exit + wrapper fallback; make it visible in the dashboard. Prefer the CLI-flag path the moment it exists.
3. **Edge cost/abuse.** Public tunnels invite abuse. Anonymous rate limits, banned-subdomain list (sish has this), and auth-gated persistent slugs.
4. **Config drift on multiplayer repos.** Two contributors, two tokens, one slug: enforce single live binding + clear takeover UX.
5. **SSH availability on the client.** Fine on his remote box; the WSS transport (v2) removes this constraint for everyone else.

---

### Appendix — end-to-end flow (claimed project)

```mermaid
sequenceDiagram
  participant Dev as Developer
  participant CLI as devperch CLI
  participant Next as next dev
  participant Edge as devperch.com edge
  participant Phone as Phone

  Dev->>CLI: npx devperch dev
  CLI->>CLI: read devperch.json (+ token)
  CLI->>Next: patch config, write env, start next dev
  CLI->>Edge: open reverse tunnel, bind slug (auth: token)
  Edge-->>CLI: bound https://my-app.devperch.com
  CLI-->>Dev: print URL + QR, open dashboard :4040
  Phone->>Edge: GET https://my-app.devperch.com
  Edge->>CLI: forward request over tunnel
  CLI->>Next: proxy → localhost:3000 (log for dashboard)
  Next-->>Phone: HTML + HMR wss (Fast Refresh live)
```
