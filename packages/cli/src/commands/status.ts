import { loadIdentity } from "../identity.js";
import { readInjectedState } from "../nextjs.js";
import type { DashboardState, Health } from "../types.js";
import { bold, cyan, dim, green, info, red, warn, yellow } from "../util/log.js";

export interface StatusOptions {
  edge: string;
}

/** Dashboard ports we might have chosen during `dev` (get-port scans upward). */
const DASHBOARD_PORTS = Array.from({ length: 20 }, (_, i) => 4040 + i);

/**
 * §9 — `devperch status`: show the resolved URL, live tunnel + HMR health, and
 * exactly what devperch injected. Health is read from a running `dev` session's
 * dashboard API if one is reachable; otherwise we report "not running" and fall
 * back to the on-disk injected state.
 */
export async function status(opts: StatusOptions): Promise<void> {
  const id = await loadIdentity({ edge: opts.edge });
  const host = `${id.slug}.${id.edge}`;
  const url = `https://${host}`;

  info(`project    ${bold(id.slug)}${id.anonymous ? dim("  (anonymous — not claimed)") : ""}`);
  console.log(`   ${dim("url")}       ${cyan(url)}`);
  console.log(`   ${dim("edge")}      ${id.edge}`);
  console.log(`   ${dim("port")}      ${id.port ?? 3000}`);
  console.log(`   ${dim("wildcard")}  ${id.wildcard ? "yes  " + dim(`(+ *.${host})`) : "no"}`);
  if (id.projectId) console.log(`   ${dim("projectId")} ${id.projectId}`);
  console.log("");

  const live = await probeDashboard();
  if (live) {
    printHealth(live.health);
  } else {
    warn(`no running session — start one with ${bold("devperch dev")}`);
    console.log(`   ${dim("tunnel")}    ${dim("not running")}`);
    console.log(`   ${dim("hmr")}       ${dim("not running")}`);
  }
  console.log("");

  const injected = live?.injected ?? readInjectedState(host, id.wildcard, id.root);
  info("injected state");
  console.log(`   ${dim("allowedDevOrigins")} ${injected.allowedDevOrigins.join(", ") || dim("none")}`);
  const envKeys = Object.keys(injected.env);
  console.log(`   ${dim("env")}               ${envKeys.length ? envKeys.join(", ") : dim("none")}`);
  console.log(`   ${dim("csp")}               ${injected.csp ?? dim("none")}`);
}

function printHealth(health: Health): void {
  const tunnel =
    health.tunnel === "connected"
      ? green("connected")
      : health.tunnel === "connecting"
        ? yellow("connecting")
        : red("disconnected");
  const hmr =
    health.hmr === "alive" ? green("alive") : health.hmr === "dead" ? red("dead") : yellow("unknown");
  info("health");
  console.log(`   ${dim("tunnel")}    ${tunnel}`);
  console.log(`   ${dim("hmr")}       ${hmr}`);
  if (health.reconnects > 0) {
    console.log(`   ${dim("reconnects")} ${health.reconnects}`);
  }
}

/** Probe the local dashboard API across the ports `dev` may have used. */
async function probeDashboard(): Promise<DashboardState | undefined> {
  for (const port of DASHBOARD_PORTS) {
    const state = await fetchState(port);
    if (state) return state;
  }
  return undefined;
}

async function fetchState(port: number): Promise<DashboardState | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 250);
  try {
    const res = await fetch(`http://localhost:${port}/api/state`, { signal: controller.signal });
    if (!res.ok) return undefined;
    return (await res.json()) as DashboardState;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
