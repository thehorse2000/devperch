import { execa, type ResultPromise } from "execa";

/**
 * §7.1 — v1 transport: ride SSH remote-forwarding against a sish-style edge.
 * This is a thin wrapper the CLI shells out to; §7.2 replaces it with a native
 * WSS multiplexer without changing the {@link SshTunnel} surface.
 *
 *   ssh -R <slug>:80:localhost:<proxyPort> edge.devperch.com -p 2222
 */

export interface OpenSshTunnelOptions {
  edge: string;
  slug: string;
  wildcard: boolean;
  remotePort: number;
  localPort: number;
  /** Path to the private key registered with the edge (§7.1 auth). */
  key: string;
  /** SSH port of the edge. Defaults to 2222 (sish convention). */
  sshPort?: number;
  /** Retry the connection when it drops. Defaults to true. */
  autoReconnect?: boolean;
}

export interface SshTunnel {
  proc: ResultPromise;
  status: TunnelStatus;
  /** Resolves once the remote binding looks established (or after a short grace). */
  ready: Promise<void>;
  close(): void;
}

export interface TunnelStatus {
  state: "connecting" | "connected" | "disconnected";
  reconnects: number;
  lastReconnect: number | null;
}

export async function openSshTunnel(o: OpenSshTunnelOptions): Promise<SshTunnel> {
  const sshPort = o.sshPort ?? 2222;
  const autoReconnect = o.autoReconnect ?? true;

  // sish-style remote binding: <slug> chooses the persistent subdomain, gated by
  // our key. Wildcard mode maps *.<slug> for per-tenant subdomains (§6).
  const bind = `${o.wildcard ? "*." : ""}${o.slug}:${o.remotePort}:localhost:${o.localPort}`;
  const args = [
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=3",
    "-o",
    "ExitOnForwardFailure=yes",
    "-i",
    o.key,
    "-N", // no remote command; forwarding only
    "-R",
    bind,
    "-p",
    String(sshPort),
    `edge.${o.edge}`,
  ];

  const status: TunnelStatus = {
    state: "connecting",
    reconnects: 0,
    lastReconnect: null,
  };

  let closed = false;
  let proc = spawn();
  let resolveReady: () => void;
  const ready = new Promise<void>((r) => {
    resolveReady = r;
  });

  function spawn(): ResultPromise {
    const child = execa("ssh", args, { stdio: ["ignore", "pipe", "pipe"], reject: false });
    status.state = "connecting";

    // sish prints the bound URL on connect; treat any stdout as "up".
    child.stdout?.on("data", () => markConnected());
    // ssh reports forwarding on stderr; presence of the pipe without an early
    // exit is our best readiness signal in the SSH bootstrap.
    child.stderr?.on("data", (chunk: Buffer) => {
      const line = chunk.toString();
      if (/remote forward success|Authenticated|Entering interactive/i.test(line)) {
        markConnected();
      }
    });

    void child.then((result) => {
      if (closed) return;
      status.state = "disconnected";
      if (autoReconnect && !result.timedOut) reconnect();
    });

    return child;
  }

  function markConnected(): void {
    if (status.state !== "connected") status.state = "connected";
    resolveReady?.();
  }

  function reconnect(): void {
    status.reconnects += 1;
    status.lastReconnect = Date.now();
    const delay = Math.min(1000 * status.reconnects, 10_000);
    setTimeout(() => {
      if (!closed) proc = spawn();
    }, delay).unref();
  }

  // Give the initial connection a brief grace period before we consider the URL
  // usable, without blocking `dev` forever if the edge is unreachable.
  const grace = setTimeout(() => resolveReady?.(), 4000);
  grace.unref();

  return {
    get proc() {
      return proc;
    },
    status,
    ready,
    close: () => {
      closed = true;
      clearTimeout(grace);
      proc.kill("SIGTERM");
    },
  };
}
