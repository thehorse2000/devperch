import { bold, cyan, info, warn } from "../util/log.js";
import { openUrl } from "../util/open.js";

export interface DashboardCommandOptions {
  /** Explicit dashboard port; otherwise we scan the range `dev` uses. */
  port?: string;
}

/** Dashboard ports `dev` may have chosen (get-port scans upward from 4040). */
const DASHBOARD_PORTS = Array.from({ length: 20 }, (_, i) => 4040 + i);

/**
 * §9 — `devperch dashboard`: open the local dashboard in the browser. The
 * dashboard is served by a running `dev` session, so this locates that session
 * (or uses `--port`) and opens it; if nothing is running it tells you to start
 * `devperch dev` first.
 */
export async function dashboard(opts: DashboardCommandOptions = {}): Promise<void> {
  const explicit = opts.port ? Number(opts.port) : undefined;
  const port = explicit ?? (await findRunningPort());

  if (port === undefined) {
    warn(`no running dashboard found — start a session with ${bold("devperch dev")} first.`);
    return;
  }

  const url = `http://localhost:${port}`;
  const opened = await openUrl(url);
  if (opened) {
    info(`opened ${cyan(url)}`);
  } else {
    info(`dashboard at ${cyan(url)} ${bold("(open it manually)")}`);
  }
}

async function findRunningPort(): Promise<number | undefined> {
  for (const port of DASHBOARD_PORTS) {
    if (await isDashboardUp(port)) return port;
  }
  return undefined;
}

async function isDashboardUp(port: number): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 250);
  try {
    const res = await fetch(`http://localhost:${port}/api/state`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
