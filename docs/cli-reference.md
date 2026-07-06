# CLI reference

Every `devperch` command, with the flags actually implemented in
[`packages/cli/src/cli.ts`](../packages/cli/src/cli.ts) and its
[`commands/`](../packages/cli/src/commands). Where the code adds flags beyond the
terse summary in ARCHITECTURE §9, this reference follows the code (see
[Divergences from §9](#divergences-from-9)).

```text
devperch dev            Start next dev + tunnel + dashboard (the 99% command)
devperch claim          Reserve this project's slug and persist identity
devperch status         Show URL and tunnel/HMR health
devperch dashboard      Open the local dashboard
devperch login          Authenticate this machine to the edge (device flow)
devperch whoami         Show current identity and owned projects
devperch config         Print resolved config
```

## Global flags

Provided by the CLI framework (`cac`) on every command:

| Flag | Description |
|---|---|
| `-h`, `--help` | Print help. |
| `-v`, `--version` | Print the version (`0.1.0`). |

The `--edge <host>` flag appears on most commands and defaults to `devperch.com`;
use it to target a self-hosted edge (see [edge deployment](./edge-deployment.md)).

---

## `devperch dev`

Start `next dev`, wire the Next.js integration layer, open the reverse tunnel,
and serve the local dashboard. This is the command you run 99% of the time
(ARCHITECTURE §9.1). See [Getting started](./getting-started.md#what-happens-step-by-step)
for the full sequence.

**Usage**

```bash
devperch dev [options]
```

**Flags**

| Flag | Description | Default |
|---|---|---|
| `--port <port>` | Local dev port to run `next dev` on. | `devperch.json` port, else `3000` |
| `--wildcard` | Map `*.<slug>.<edge>` for multi-tenant dev and allow-list the wildcard origin (§6). | off |
| `--no-dashboard` | Don't start the local dashboard. | dashboard on |
| `--edge <host>` | Edge host to bind the slug on. | `devperch.com` |
| `--command <cmd>` | Dev command override (devperch appends `-p <port>`). | `devperch.json` `devCommand`, else `next dev` |

**Examples**

```bash
# Standard run.
devperch dev

# Custom local port.
devperch dev --port 3001

# Multi-tenant dev: *.my-app.devperch.com resolves to your tunnel.
devperch dev --wildcard

# Point at a self-hosted edge, and use a custom dev command.
devperch dev --edge my-host.com --command "pnpm dev"

# Headless: no dashboard.
devperch dev --no-dashboard
```

---

## `devperch claim`

Reserve this project's slug and persist its identity: the committed
`devperch.json`, the gitignored `.devperch/credentials.json`, and an `ed25519`
project keypair at `.devperch/id_ed25519` (ARCHITECTURE §6). Also ensures
`.devperch/` is in `.gitignore`. See
[the claim flow](./getting-started.md#the-claim-flow).

**Usage**

```bash
devperch claim [options]
```

**Flags**

| Flag | Description | Default |
|---|---|---|
| `--slug <slug>` | Desired subdomain. | `package.json` name (slugified), else the directory name |
| `--edge <host>` | Edge host to record. | existing config, else `devperch.com` |
| `--wildcard` | Reserve `*.<slug>` for multi-tenant dev. | off |
| `--port <port>` | Local dev port to record in `devperch.json`. | existing config, else `3000` |
| `--command <cmd>` | Dev command to record in `devperch.json`. | existing config, else `next dev` |

**Examples**

```bash
# Claim using the package.json name as the slug.
devperch claim

# Choose an explicit slug and reserve the wildcard.
devperch claim --slug blue-intelligence --wildcard

# Record a custom port and dev command.
devperch claim --port 3001 --command "pnpm dev"
```

After claiming, commit `devperch.json`, then run `devperch login` and
`devperch dev` (the command prints these next steps).

---

## `devperch status`

Show the resolved URL, live tunnel + HMR health, and exactly what devperch has
injected into the project (ARCHITECTURE §9). Health is read from a running `dev`
session's dashboard API (probed across ports `4040`–`4059`); if nothing is
running, it reports "not running" and reads the injected state from disk.

**Usage**

```bash
devperch status [options]
```

**Flags**

| Flag | Description | Default |
|---|---|---|
| `--edge <host>` | Edge host used to resolve the URL when not set in `devperch.json`. | `devperch.com` |

**Example**

```bash
devperch status
```

```text
ℹ project    my-next-app
   url       https://my-next-app.devperch.com
   edge      devperch.com
   port      3000
   wildcard  no
   projectId prj_9f2a7c1e

ℹ health
   tunnel    connected
   hmr       alive

ℹ injected state
   allowedDevOrigins my-next-app.devperch.com
   env               DEVPERCH_URL, NEXT_PUBLIC_APP_URL
   csp               none
```

---

## `devperch dashboard`

Open the local dashboard in your browser. The dashboard is served by a running
`dev` session, so this locates that session (scanning ports `4040`–`4059`) or
uses `--port`, and opens it. If nothing is running, it tells you to start
`devperch dev` first.

**Usage**

```bash
devperch dashboard [options]
```

**Flags**

| Flag | Description | Default |
|---|---|---|
| `--port <port>` | Dashboard port to open. | the running session's port |

**Example**

```bash
devperch dashboard
devperch dashboard --port 4041
```

---

## `devperch login`

Authenticate this machine to the edge with an OAuth-style device authorization
grant (RFC 8628, ARCHITECTURE §11). The edge issues a short user code you approve
in a browser; the CLI polls for the owner token and saves it to
`~/.devperch/auth.json`. See
[the login device flow](./getting-started.md#the-login-device-flow).

**Usage**

```bash
devperch login [options]
```

**Flags**

| Flag | Description | Default |
|---|---|---|
| `--edge <host>` | Edge host to authenticate against. | `devperch.com` |

**Example**

```bash
devperch login
devperch login --edge my-host.com
```

The target edge must expose the device-flow API (`/api/device/code` and
`/api/device/token`).

---

## `devperch whoami`

Show the machine identity established by `devperch login`, the current project's
committed identity (if you're inside a claimed repo), and the owner's projects as
reported by the edge (ARCHITECTURE §9). The token is masked for display.

**Usage**

```bash
devperch whoami [options]
```

**Flags**

| Flag | Description | Default |
|---|---|---|
| `--edge <host>` | Edge host (used when querying owned projects). | `devperch.com` |

**Example**

```bash
devperch whoami
```

```text
ℹ logged in as ada
   edge   devperch.com
   token  dvp_live_…3b9c

ℹ current project
   slug       my-next-app → https://my-next-app.devperch.com
   projectId  prj_9f2a7c1e
```

The owned-projects list is best-effort: it queries `GET /api/projects` on the
edge and is omitted if that endpoint isn't available (it may not exist in v1).

---

## `devperch config`

Print the resolved configuration after applying the §6 resolution order — slug,
URL, edge, port, framework, dev command, wildcard, and `projectId`. Use `--json`
for a machine-readable payload (useful in scripts).

**Usage**

```bash
devperch config [options]
```

**Flags**

| Flag | Description | Default |
|---|---|---|
| `--edge <host>` | Edge host used to resolve the URL when not set in `devperch.json`. | `devperch.com` |
| `--json` | Emit machine-readable JSON instead of the human table. | off |

**Examples**

```bash
devperch config
```

```text
ℹ resolved config
   slug       my-next-app
   url        https://my-next-app.devperch.com
   edge       devperch.com
   port       3000
   framework  next
   devCommand next dev
   wildcard   false
   projectId  prj_9f2a7c1e
```

```bash
devperch config --json
```

```json
{
  "slug": "my-next-app",
  "projectId": "prj_9f2a7c1e",
  "framework": "next",
  "devCommand": "next dev",
  "port": 3000,
  "wildcard": false,
  "edge": "devperch.com",
  "url": "https://my-next-app.devperch.com",
  "anonymous": false
}
```

---

## Divergences from §9

ARCHITECTURE §9 lists the command surface tersely; the implemented CLI matches it
and adds flags. Where they differ, **the code is authoritative**:

- **More flags than §9 documents.** §9 only spells out `dev` flags. The code also
  gives `--edge <host>` to `claim`, `status`, `login`, `whoami`, and `config`;
  `claim` additionally takes `--slug`, `--wildcard`, `--port`, and `--command`;
  `dashboard` takes `--port`; and `config` takes `--json`.
- **No `devperch init` command.** ARCHITECTURE §6/§12 mentions `devperch init`
  adding `.devperch/` to `.gitignore`. There is no `init` command; that gitignore
  bootstrap is performed by `devperch claim` instead.
- **`--command` placeholder.** §9's summary writes `--command "<cmd>"`; the option
  is defined as `--command <cmd>` (the quotes are just shell quoting for commands
  that contain spaces).
