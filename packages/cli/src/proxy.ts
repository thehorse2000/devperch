import http from "node:http";
import crypto from "node:crypto";

import httpProxy from "http-proxy";

import type { Health, RequestLogEntry } from "./types.js";

/**
 * §5 / §9.1 — the inspect-proxy. The tunnel terminates *here* (not at Next), so
 * every request/response — including the `/_next/webpack-hmr` WebSocket upgrade —
 * is observable and replayable before it reaches `next dev`.
 */

export interface StartInspectProxyOptions {
  /** Port the proxy listens on (tunnel target). */
  listen: number;
  /** Local `next dev` port to forward to. */
  target: number;
  /** Public host, forwarded as `X-Forwarded-Host` so Next sees the real origin (§11). */
  publicHost?: string;
  /** Max entries kept in the ring buffer. */
  bufferSize?: number;
}

export interface InspectProxy {
  server: http.Server;
  /** Ring buffer of recent requests (newest last). */
  log: RequestLogEntry[];
  /** HMR socket health, reflected in the dashboard (§8b, §10). */
  health: Pick<Health, "hmr">;
  /** Re-send a captured request to Next (§10 "Replay"). */
  replay(id: string): Promise<{ status: number; ms: number }>;
  close(): void;
}

const HMR_PATH = "/_next/webpack-hmr";

export async function startInspectProxy(opts: StartInspectProxyOptions): Promise<InspectProxy> {
  const bufferSize = opts.bufferSize ?? 500;
  const targetOrigin = `http://127.0.0.1:${opts.target}`;
  const log: RequestLogEntry[] = [];
  const health: Pick<Health, "hmr"> = { hmr: "unknown" };
  let hmrConnections = 0;

  const proxy = httpProxy.createProxyServer({
    target: targetOrigin,
    ws: true,
    xfwd: true, // adds X-Forwarded-For / -Proto / -Host
    changeOrigin: false, // preserve Host so Next sees the public host (§11)
    autoRewrite: false,
  });

  proxy.on("error", (err, _req, res) => {
    if (res instanceof http.ServerResponse && !res.headersSent) {
      res.writeHead(502, { "content-type": "text/plain" });
      res.end(`devperch: upstream not reachable on :${opts.target} (${err.message})`);
    }
  });

  const push = (entry: RequestLogEntry): void => {
    log.push(entry);
    if (log.length > bufferSize) log.splice(0, log.length - bufferSize);
  };

  const server = http.createServer((req, res) => {
    const started = Date.now();
    const id = crypto.randomBytes(6).toString("hex");
    if (opts.publicHost) req.headers["x-forwarded-host"] = opts.publicHost;
    res.on("finish", () => {
      push({
        id,
        ts: started,
        method: req.method ?? "GET",
        url: req.url ?? "/",
        status: res.statusCode,
        ms: Date.now() - started,
        reqHeaders: { ...req.headers },
        contentType: String(res.getHeader("content-type") ?? ""),
      });
    });
    proxy.web(req, res);
  });

  // Forward the HMR WebSocket upgrade and track its health (§8b).
  server.on("upgrade", (req, socket, head) => {
    const isHmr = (req.url ?? "").startsWith(HMR_PATH);
    if (isHmr) {
      hmrConnections += 1;
      health.hmr = "alive";
      socket.on("close", () => {
        hmrConnections = Math.max(0, hmrConnections - 1);
        if (hmrConnections === 0) health.hmr = "dead";
      });
    }
    proxy.ws(req, socket, head);
  });

  await new Promise<void>((resolve) => server.listen(opts.listen, resolve));

  const replay = (id: string): Promise<{ status: number; ms: number }> => {
    const entry = log.find((e) => e.id === id);
    if (!entry) return Promise.reject(new Error(`no captured request ${id}`));
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const headers = { ...entry.reqHeaders };
      delete headers["content-length"]; // no body is replayed in v1 (see docs)
      const upstream = http.request(
        {
          host: "127.0.0.1",
          port: opts.target,
          method: entry.method,
          path: entry.url,
          headers: headers as http.OutgoingHttpHeaders,
        },
        (resp) => {
          resp.resume(); // drain
          resp.on("end", () =>
            resolve({ status: resp.statusCode ?? 0, ms: Date.now() - started }),
          );
        },
      );
      upstream.on("error", reject);
      upstream.end();
    });
  };

  return {
    server,
    log,
    health,
    replay,
    close: () => {
      server.close();
      proxy.close();
    },
  };
}
