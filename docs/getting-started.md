# Getting started

This guide takes you from zero to a live, HTTPS, reachable-from-anywhere URL for
your Next.js dev server, and explains exactly what devperch does to get there.

## Install

devperch is published to npm as [`devperch`](https://www.npmjs.com/package/devperch).
Install it globally:

```bash
npm i -g devperch
```

Or skip the install entirely and run it on demand with `npx`:

```bash
npx devperch dev
```

Requirements:

- **Node.js ≥ 20** (declared in the package `engines`).
- An **SSH client** on your `PATH`. The v1 transport shells out to `ssh` to open
  the reverse tunnel (ARCHITECTURE §7.1). The v2 native WSS transport will remove
  this dependency (§7.2).

## Your first run

From the root of a Next.js project:

```bash
cd my-next-app
npx devperch dev
```

You'll see a banner with your public URL, a scannable QR code, and the dashboard
address:

```text
  ⬡ devperch   https://my-next-app.devperch.com
  ⬡ dashboard  http://localhost:4040

  <QR code for the URL>
```

Open the URL on any device — including your phone, via the QR code — and you're
hitting your local `next dev` over real HTTPS, with Fast Refresh (HMR) working.

> The dashboard server starts on `http://localhost:4040` and its URL is printed
> in the banner. To pop it open in a browser, run [`devperch dashboard`](./cli-reference.md#devperch-dashboard).

## What happens, step by step

`devperch dev` owns the whole session and sequences the work so a config change
never needs a manual dev-server restart (ARCHITECTURE §8d). In order:

1. **Resolve identity (§6).** devperch reads `devperch.json` (committed) and
   `.devperch/credentials.json` (gitignored) if they exist. With no
   `devperch.json`, it runs in **anonymous mode** (see below).
2. **Patch `next.config.*` (§8a).** It AST-merges `allowedDevOrigins` for your
   host into a managed, restore-on-exit block. If there's no config file it
   creates a minimal `next.config.mjs`; if the config shape can't be merged it
   falls back to a wrapper config. See
   [Next.js integration](./nextjs-integration.md).
3. **Write `.env.local` (§8c).** It writes `DEVPERCH_URL` and
   `NEXT_PUBLIC_APP_URL` (both your public URL) into a managed block, so OAuth
   callbacks, webhooks, and absolute URLs resolve to a stable address.
4. **Start the inspect-proxy (§5) on `:4041`.** The tunnel terminates here, not
   at Next, so every request/response — including the `/_next/webpack-hmr`
   WebSocket upgrade — is observable and replayable before it reaches Next.
5. **Start `next dev` (§8d).** devperch runs your dev command (default
   `next dev`) on the chosen local port so it controls restart sequencing.
6. **Open the reverse tunnel (§7.1).** An `ssh -R` reverse forward binds your
   slug on the edge and points it at the local inspect-proxy.
7. **Start the dashboard (§10) on `:4040`** (when not disabled) and print the URL
   + QR.

On exit (Ctrl-C, or if `next dev` stops), devperch restores every file it touched
using the persisted undo record in `.devperch/undo.json`, then closes the tunnel,
proxy, and dashboard.

> Ports are chosen with `get-port`, scanning upward from the defaults: the
> dashboard from `4040` and the inspect-proxy from `4041`. If a default is busy,
> devperch picks the next free port.

## Anonymous mode vs. claimed mode

devperch is **anonymous-first** (ARCHITECTURE §3): you get a working URL before
any account or file exists, then `claim` to make it persistent and owned.

### Anonymous mode (no `devperch.json`)

If there's no `devperch.json`, devperch derives a slug from your
`package.json` name (falling back to a random slug like `brave-catfish-98` when
there's no name), gives you a working URL immediately, and **persists nothing**.
`dev` prints a hint reminding you to `claim` if you want to keep the URL.

Because nothing is committed, a fresh checkout won't reproduce the same URL — the
identity lives only for that session.

### Claimed mode (`devperch claim`)

Claiming reserves your slug and writes the two-file identity from §6:

- **`devperch.json`** — committed, **no secrets**. Holds `slug`, `projectId`,
  `framework`, `devCommand`, `port`, `wildcard`, and `edge`. This is what makes
  the URL survive `git clone`.
- **`.devperch/credentials.json`** — gitignored, per-machine. Holds the owner
  `token` and `keyId` that authorize binding this slug.

Once claimed, the URL is persistent and owned: only a token authorized for that
`projectId` can bind the slug; anyone else falls back to anonymous (§6, §11).

## The claim flow

```bash
devperch claim
```

`claim` (ARCHITECTURE §6):

1. Ensures `.devperch/` is listed in `.gitignore` (added automatically if
   missing).
2. Generates an `ed25519` project keypair at `.devperch/id_ed25519` (via
   `ssh-keygen`) if one doesn't exist — this is the key the reverse tunnel
   presents to the edge (§7.1, §11).
3. Writes **`devperch.json`** with the resolved `slug` (from `--slug`, an
   existing config, your `package.json` name, or the directory name) and a new
   `projectId` like `prj_9f2a7c1e`.
4. Writes **`.devperch/credentials.json`** with an owner `token`
   (`dvp_live_…`) and `keyId` if one isn't already present.

It then prints the next steps:

```bash
git add devperch.json && git commit -m "devperch: claim my-next-app"
devperch login   # authorize this machine + register the key with the edge
devperch dev
```

`claim` accepts flags to set the recorded identity up front — `--slug`,
`--wildcard`, `--port`, `--command`, and `--edge`. See the
[CLI reference](./cli-reference.md#devperch-claim).

> **v1 note.** In v1 the edge is sish-style and `claim` mints the project
> credentials locally; registering the public key with the edge happens
> out-of-band (see [edge deployment](./edge-deployment.md)). `devperch login`
> automates authorizing the machine. This differs slightly from ARCHITECTURE §11,
> which frames claiming as requiring login first — the code generates local
> credentials and points you at `login` as the follow-up.

## The login device flow

```bash
devperch login
```

`login` authenticates this machine to the edge with an OAuth-style **device
authorization grant** (RFC 8628), the same pattern as ARCHITECTURE §11:

1. The CLI requests a device code from `POST https://<edge>/api/device/code`.
2. It prints a short user code and a verification URL, and opens the URL in your
   browser:

   ```text
   1. visit  https://devperch.com/device
   2. enter  WDJB-MJHT
   ```

3. You approve it in the browser while the CLI polls
   `POST https://<edge>/api/device/token` (honoring the RFC 8628 `interval` and
   `slow_down` backoff).
4. On approval, the owner token is saved to `~/.devperch/auth.json` — the
   per-machine identity, distinct from a project's `.devperch/credentials.json`.

Check who you are and which projects you own with
[`devperch whoami`](./cli-reference.md#devperch-whoami).

> `login` (and `claim`'s device-flow follow-up) require the edge to expose the
> device-flow API. The managed edge at `devperch.com` does; a self-hosted edge
> must implement it — see [edge deployment](./edge-deployment.md).

## Next steps

- [CLI reference](./cli-reference.md) — every command and flag.
- [Next.js integration](./nextjs-integration.md) — what devperch writes into your
  project and how it's kept reversible.
- [Edge deployment](./edge-deployment.md) — run your own edge on your own domain.
