# devperch documentation

**devperch** gives any local `next dev` a permanent, HTTPS, reachable-from-anywhere
URL — `https://<project>.devperch.com` — with every Next.js papercut
(cross-origin `allowedDevOrigins`, HMR-over-WSS, dev CSP, public base-URL env)
wired for you, in one command:

```bash
cd my-next-app
npx devperch dev
# → https://my-next-app.devperch.com   (stable, HTTPS, HMR works, opens on your phone)
# → dashboard: http://localhost:4040
```

The same URL survives every restart and every `git clone` once you `claim` it.
The edge is open-source and self-hostable, so you can point the CLI at your own
domain instead of `devperch.com`.

## Contents

| Doc | What's inside |
|---|---|
| [Getting started](./getting-started.md) | Install, your first `devperch dev`, what happens step by step, and anonymous vs. claimed projects (the `claim` and `login` flows). |
| [CLI reference](./cli-reference.md) | Every command (`dev`, `claim`, `status`, `dashboard`, `login`, `whoami`, `config`) with its real flags, usage, and examples. |
| [Edge deployment](./edge-deployment.md) | Self-hosting the open-source SSH-bootstrap edge: wildcard TLS via Let's Encrypt DNS-01, a `docker-compose.yml`, DNS records, and `--edge my-host.com`. |
| [Next.js integration](./nextjs-integration.md) | Deep dive on the framework wiring: the `allowedDevOrigins` managed block, HMR over `wss://`, `.env.local` injection, restart sequencing, and wildcard multi-tenant origins. |

## See also

- [../README.md](../README.md) — project overview and quick start.
- [../ARCHITECTURE.md](../ARCHITECTURE.md) — the v1 architecture and design rationale (the source of truth these docs cite by section, e.g. §8).
- [`packages/edge/README.md`](../packages/edge/README.md) — the edge package's own README.
