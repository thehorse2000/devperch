import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import type { DashboardState, Health } from "./types.js";
import type { InspectProxy } from "./proxy.js";
import type { SshTunnel } from "./tunnel/ssh.js";
import { readInjectedState } from "./nextjs.js";

/**
 * §10 — the local dashboard on :4040. Serves the built `@devperch/dashboard`
 * Vite/React app (falling back to an embedded page if it isn't built) and exposes
 * the inspect-proxy ring buffer + health over a tiny JSON API the app polls.
 */

export interface StartDashboardOptions {
  listen: number;
  proxy: InspectProxy;
  tunnel: SshTunnel;
  url: string;
  slug?: string;
  edge?: string;
  host?: string;
  wildcard?: boolean;
  anonymous?: boolean;
  root?: string;
}

export interface DashboardServer {
  server: http.Server;
  close(): void;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export async function startDashboard(opts: StartDashboardOptions): Promise<DashboardServer> {
  const host = opts.host ?? new URL(opts.url).host;
  const wildcard = opts.wildcard ?? false;
  const distDir = resolveDashboardDist();

  const snapshot = (): DashboardState => {
    const health: Health = {
      tunnel: opts.tunnel.status.state,
      hmr: opts.proxy.health.hmr,
      lastReconnect: opts.tunnel.status.lastReconnect,
      reconnects: opts.tunnel.status.reconnects,
    };
    return {
      url: opts.url,
      slug: opts.slug ?? host.split(".")[0]!,
      edge: opts.edge ?? host.split(".").slice(1).join("."),
      wildcard,
      anonymous: opts.anonymous ?? false,
      health,
      requests: opts.proxy.log.slice(-200),
      injected: readInjectedState(host, wildcard, opts.root),
    };
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${opts.listen}`);

    if (url.pathname === "/api/state") {
      return sendJson(res, 200, snapshot());
    }

    if (url.pathname === "/api/replay" && req.method === "POST") {
      return readBody(req).then(async (body) => {
        const id = (safeParse(body) as { id?: string } | undefined)?.id;
        if (!id) return sendJson(res, 400, { error: "missing id" });
        try {
          const result = await opts.proxy.replay(id);
          sendJson(res, 200, result);
        } catch (err) {
          sendJson(res, 502, { error: (err as Error).message });
        }
      });
    }

    // Static assets from the built dashboard, with SPA fallback to index.html.
    if (distDir) return serveStatic(distDir, url.pathname, res);

    // No built app available — serve a self-contained fallback page.
    res.writeHead(200, { "content-type": MIME[".html"]! });
    res.end(fallbackHtml());
  });

  await new Promise<void>((resolve) => server.listen(opts.listen, resolve));

  return {
    server,
    close: () => server.close(),
  };
}

// ---------------------------------------------------------------------------

function resolveDashboardDist(): string | undefined {
  // 1) Resolve the published/workspace-linked package.
  try {
    const require = createRequire(import.meta.url);
    const pkgJson = require.resolve("@devperch/dashboard/package.json");
    const dist = path.join(path.dirname(pkgJson), "dist");
    if (fs.existsSync(path.join(dist, "index.html"))) return dist;
  } catch {
    // not resolvable — fall through
  }
  // 2) Monorepo dev fallback: ../../dashboard/dist relative to this file.
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const dist = path.resolve(here, "../../dashboard/dist");
    if (fs.existsSync(path.join(dist, "index.html"))) return dist;
  } catch {
    // ignore
  }
  return undefined;
}

function serveStatic(distDir: string, pathname: string, res: http.ServerResponse): void {
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.join(distDir, rel);
  // Prevent path traversal outside the dist directory.
  if (!filePath.startsWith(distDir)) {
    res.writeHead(403).end();
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      // SPA fallback.
      fs.readFile(path.join(distDir, "index.html"), (e2, html) => {
        if (e2) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { "content-type": MIME[".html"]! });
        res.end(html);
      });
      return;
    }
    const type = MIME[path.extname(filePath)] ?? "application/octet-stream";
    res.writeHead(200, { "content-type": type });
    res.end(data);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": MIME[".json"]! });
  res.end(JSON.stringify(body));
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Minimal standalone dashboard used when `@devperch/dashboard` isn't built. */
function fallbackHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>devperch</title>
  <style>
    :root { color-scheme: dark; }
    body { font: 14px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; margin: 0; background:#0b0d10; color:#e7edf3; }
    header { padding: 20px 24px; border-bottom: 1px solid #1c2430; }
    h1 { font-size: 15px; margin: 0; letter-spacing: .04em; }
    main { padding: 24px; display: grid; gap: 16px; max-width: 900px; }
    .card { border: 1px solid #1c2430; border-radius: 10px; padding: 16px; background:#0f1319; }
    .url { font-size: 20px; font-weight: 600; }
    .row { display:flex; gap:12px; align-items:center; }
    .dot { width:9px; height:9px; border-radius:50%; background:#3b4657; }
    .ok { background:#37d67a; } .bad { background:#ff5c5c; } .warn { background:#ffb020; }
    table { width:100%; border-collapse: collapse; font-size:12px; }
    td, th { text-align:left; padding:4px 8px; border-bottom:1px solid #161d27; }
    .muted { color:#8b98a9; }
  </style>
</head>
<body>
  <header><h1>⬡ devperch</h1></header>
  <main>
    <div class="card"><div class="muted">Public URL</div><div class="url" id="url">…</div></div>
    <div class="card">
      <div class="muted">Health</div>
      <div class="row"><span class="dot" id="tunnel-dot"></span><span id="tunnel">tunnel</span></div>
      <div class="row"><span class="dot" id="hmr-dot"></span><span id="hmr">HMR</span></div>
    </div>
    <div class="card">
      <div class="muted">Requests</div>
      <table><thead><tr><th>method</th><th>path</th><th>status</th><th>ms</th></tr></thead>
      <tbody id="rows"></tbody></table>
    </div>
    <div class="card"><div class="muted">Injected state</div><pre id="injected" class="muted"></pre></div>
  </main>
  <script>
    const cls = (s) => s === 'connected' || s === 'alive' ? 'dot ok' : s === 'disconnected' || s === 'dead' ? 'dot bad' : 'dot warn';
    async function tick() {
      try {
        const s = await (await fetch('/api/state')).json();
        document.getElementById('url').textContent = s.url;
        document.getElementById('tunnel').textContent = 'tunnel: ' + s.health.tunnel;
        document.getElementById('hmr').textContent = 'HMR: ' + s.health.hmr;
        document.getElementById('tunnel-dot').className = cls(s.health.tunnel);
        document.getElementById('hmr-dot').className = cls(s.health.hmr);
        document.getElementById('injected').textContent = JSON.stringify(s.injected, null, 2);
        document.getElementById('rows').innerHTML = s.requests.slice(-30).reverse()
          .map(r => '<tr><td>'+r.method+'</td><td>'+r.url+'</td><td>'+r.status+'</td><td>'+r.ms+'</td></tr>').join('');
      } catch {}
    }
    tick(); setInterval(tick, 1000);
  </script>
</body>
</html>`;
}
