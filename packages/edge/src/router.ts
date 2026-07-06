import http from "node:http";
import https from "node:https";
import type { Duplex } from "node:stream";
import type { Socket } from "node:net";

import type { CertManager } from "./cert-manager.js";
import type { Registry } from "./registry.js";

/**
 * §7.3 — the edge router. Terminates `*.<domain>` TLS, resolves the `Host`
 * header to a live tunnel via the {@link Registry}, and proxies HTTP requests
 * plus WebSocket upgrades over a per-request forwarded stream to the client.
 *
 * TLS is optional: if the {@link CertManager} has no certificate, only the HTTP
 * listener starts (correct behind a TLS-terminating load balancer).
 */

export interface RouterOptions {
  registry: Registry;
  certManager: CertManager;
  /** Plain HTTP port (ACME http redirect + LB backend). Default 80. */
  httpPort?: number;
  /** TLS port. Default 443. Started only when a certificate is present. */
  httpsPort?: number;
  /** Redirect http→https on the plain listener. Default true when TLS is on. */
  redirectToHttps?: boolean;
}

export interface Router {
  httpServer: http.Server;
  httpsServer?: https.Server;
  listen(): Promise<void>;
  close(): Promise<void>;
}

export function createRouter(opts: RouterOptions): Router {
  const { registry, certManager } = opts;
  const httpPort = opts.httpPort ?? 80;
  const httpsPort = opts.httpsPort ?? 443;
  const tlsEnabled = certManager.hasContext();
  const redirect = (opts.redirectToHttps ?? true) && tlsEnabled;

  const handleRequest = makeRequestHandler(registry);
  const handleUpgrade = makeUpgradeHandler(registry);

  const httpServer = http.createServer((req, res) => {
    if (redirect) {
      const host = (req.headers.host ?? "").split(":")[0];
      res.writeHead(308, { location: `https://${host}${req.url ?? "/"}` });
      res.end();
      return;
    }
    handleRequest(req, res);
  });
  if (!redirect) httpServer.on("upgrade", handleUpgrade);

  let httpsServer: https.Server | undefined;
  if (tlsEnabled) {
    httpsServer = https.createServer({ SNICallback: certManager.sniCallback });
    httpsServer.on("request", handleRequest);
    httpsServer.on("upgrade", handleUpgrade);
  }

  return {
    httpServer,
    httpsServer,
    listen: async () => {
      await listen(httpServer, httpPort);
      if (httpsServer) await listen(httpsServer, httpsPort);
    },
    close: async () => {
      await close(httpServer);
      if (httpsServer) await close(httpsServer);
    },
  };
}

// ---------------------------------------------------------------------------

function makeRequestHandler(registry: Registry) {
  return function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    const lb = registry.resolveHost(req.headers.host ?? "");
    if (!lb) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("devperch: no tunnel bound for this host\n");
      return;
    }

    const origin = originOf(req.socket);
    lb.conn
      .openStream(origin)
      .then((stream) => proxyHttp(req, res, stream))
      .catch((err: Error) => {
        if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
        res.end(`devperch: tunnel error (${err.message})\n`);
      });
  };
}

/**
 * Forward a parsed request over the tunnel stream. The stream is a single-use
 * duplex to the client's inspect-proxy, so we use `agent: false` +
 * `createConnection` to send exactly one request down it.
 */
function proxyHttp(req: http.IncomingMessage, res: http.ServerResponse, stream: Duplex): void {
  const upstream = http.request(
    {
      method: req.method,
      path: req.url,
      headers: req.headers,
      agent: false,
      createConnection: () => stream as unknown as Socket,
      // Preserve the client-supplied Host (§11 origin correctness).
      setHost: false,
    },
    (upRes) => {
      res.writeHead(upRes.statusCode ?? 502, upRes.headers);
      upRes.pipe(res);
    },
  );
  upstream.on("error", (err) => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end(`devperch: upstream error (${err.message})\n`);
  });
  req.pipe(upstream);
}

function makeUpgradeHandler(registry: Registry) {
  return function handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): void {
    const lb = registry.resolveHost(req.headers.host ?? "");
    if (!lb) {
      socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
      return;
    }
    const origin = originOf(socket as unknown as Socket);
    lb.conn
      .openStream(origin)
      .then((stream) => {
        // Replay the upgrade request onto the tunnel, then splice the sockets.
        stream.write(rebuildRequestHead(req));
        if (head?.length) stream.write(head);
        socket.pipe(stream);
        stream.pipe(socket);
        const drop = (): void => {
          socket.destroy();
          stream.destroy();
        };
        socket.on("error", drop);
        stream.on("error", drop);
      })
      .catch(() => socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"));
  };
}

/** Serialize the request line + headers back to raw bytes for a WS upgrade. */
function rebuildRequestHead(req: http.IncomingMessage): string {
  const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
  const raw = req.rawHeaders;
  for (let i = 0; i < raw.length; i += 2) {
    lines.push(`${raw[i]}: ${raw[i + 1]}`);
  }
  return lines.join("\r\n") + "\r\n\r\n";
}

function originOf(socket: Socket): { srcIp: string; srcPort: number } {
  return { srcIp: socket.remoteAddress ?? "0.0.0.0", srcPort: socket.remotePort ?? 0 };
}

function listen(server: http.Server | https.Server, port: number): Promise<void> {
  return new Promise((resolve) => server.listen(port, () => resolve()));
}

function close(server: http.Server | https.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}
