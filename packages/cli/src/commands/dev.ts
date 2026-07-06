import { execa } from "execa";
import getPort from "get-port";
import qrcode from "qrcode-terminal";

import { loadIdentity } from "../identity.js"; // reads devperch.json + .devperch/credentials.json
import { patchNextConfig, writeEnv, restore } from "../nextjs.js"; // §8, reversible
import { startInspectProxy } from "../proxy.js"; // :4041 → next, records for dashboard
import { startDashboard } from "../dashboard.js"; // :4040
import { openSshTunnel } from "../tunnel/ssh.js"; // v1 transport (swap for wss in v2)
import { banner, bold, cyan, dim, info, warn, green } from "../util/log.js";

export interface DevOptions {
  port?: string;
  wildcard?: boolean;
  /** cac maps `--no-dashboard` to `dashboard: false`. */
  dashboard?: boolean;
  edge: string;
  command?: string;
}

/**
 * §9.1 — the core orchestration. Sequencing matters (§8d): wire Next.js *before*
 * starting it, then bring the tunnel up, so config changes never need a manual
 * dev-server restart.
 */
export async function runDev(opts: DevOptions): Promise<void> {
  const id = await loadIdentity({ edge: opts.edge }); // anonymous if no devperch.json
  const host = `${id.slug}.${opts.edge}`;
  const url = `https://${host}`;
  const devPort = Number(opts.port ?? id.port ?? 3000);
  const proxyPort = await getPort({ port: portRange(4041) });

  if (id.anonymous) {
    warn(
      `anonymous mode — URL works now but nothing is persisted. Run ${bold("devperch claim")} to keep ${cyan(url)}.`,
    );
  }

  // 1) Wire Next.js BEFORE starting it (idempotent + restored on exit).
  const undo = await patchNextConfig({ host, wildcard: !!opts.wildcard, root: id.root });
  await writeEnv({ DEVPERCH_URL: url, NEXT_PUBLIC_APP_URL: url }, { root: id.root });

  // 2) Local inspect-proxy: tunnel terminates here, forwards to Next (incl. HMR upgrade).
  const proxy = await startInspectProxy({ listen: proxyPort, target: devPort, publicHost: host });

  // 3) Start next dev owned by us (so restart sequencing is correct).
  const devCmd = (opts.command ?? id.devCommand ?? "next dev").split(" ");
  info(`starting ${bold(devCmd.join(" "))} on :${devPort}`);
  const next = execa(devCmd[0]!, [...devCmd.slice(1), "-p", String(devPort)], {
    stdio: "inherit",
    reject: false,
  });

  // 4) Persistent reverse tunnel: <slug>[.wildcard] → local proxy.
  const tunnel = await openSshTunnel({
    edge: opts.edge,
    slug: id.slug,
    wildcard: !!opts.wildcard,
    remotePort: 80,
    localPort: proxyPort,
    key: id.keyPath,
  });

  // 5) Dashboard + surface the URL.
  let dashboard: { close(): void } | undefined;
  if (opts.dashboard !== false) {
    const dashPort = await getPort({ port: portRange(4040) });
    dashboard = await startDashboard({
      listen: dashPort,
      proxy,
      tunnel,
      url,
      slug: id.slug,
      edge: opts.edge,
      host,
      wildcard: !!opts.wildcard,
      anonymous: id.anonymous,
      root: id.root,
    });
    banner([
      `${green("⬡")} devperch   ${bold(url)}${opts.wildcard ? dim(`  (+ *.${host})`) : ""}`,
      `${green("⬡")} dashboard  ${bold(`http://localhost:${dashPort}`)}`,
    ]);
  } else {
    banner([`${green("⬡")} devperch   ${bold(url)}`]);
  }
  qrcode.generate(url, { small: true });

  let cleaningUp = false;
  const cleanup = async (): Promise<void> => {
    if (cleaningUp) return;
    cleaningUp = true;
    info("shutting down — restoring config…");
    await restore(undo, id.root);
    tunnel.close();
    proxy.close();
    dashboard?.close();
    next.kill();
    process.exit(0);
  };

  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
  // If next dev exits on its own, tear the rest down too.
  void next.then(() => cleanup());
}

/** get-port accepts an iterable of preferred ports; try a small ascending range. */
function portRange(start: number): number[] {
  return Array.from({ length: 20 }, (_, i) => start + i);
}
