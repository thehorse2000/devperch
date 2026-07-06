#!/usr/bin/env node
import { cac } from "cac";

import { runDev } from "./commands/dev.js";
import { claim } from "./commands/claim.js";
import { status } from "./commands/status.js";
import { dashboard } from "./commands/dashboard.js";
import { login } from "./commands/login.js";
import { whoami } from "./commands/whoami.js";
import { config } from "./commands/config.js";
import { error } from "./util/log.js";

/** Kept in sync with package.json#version. */
const VERSION = "0.1.0";

/** Default managed edge; override per-command with `--edge <host>`. */
const DEFAULT_EDGE = "devperch.com";

const cli = cac("devperch");

// devperch dev — the 99% command (§9.1). Wire Next.js + tunnel + dashboard.
cli
  .command("dev", "Start next dev + tunnel + dashboard")
  .option("--port <port>", "Local dev port")
  .option("--wildcard", "Map *.<slug>.devperch.com for multi-tenant dev")
  .option("--no-dashboard", "Disable the local dashboard")
  .option("--edge <host>", "Edge host", { default: DEFAULT_EDGE })
  .option("--command <cmd>", "Dev command override")
  .action(runDev);

// devperch claim — reserve the slug + persist identity (§6).
cli
  .command("claim", "Reserve this project's slug and persist identity")
  .option("--slug <slug>", "Desired subdomain (defaults to package.json name)")
  .option("--edge <host>", "Edge host", { default: DEFAULT_EDGE })
  .option("--wildcard", "Reserve *.<slug> for multi-tenant dev")
  .option("--port <port>", "Local dev port to record")
  .option("--command <cmd>", "Dev command to record")
  .action(claim);

// devperch status — URL, tunnel/HMR health, injected env (§9).
cli
  .command("status", "Show URL and tunnel/HMR health")
  .option("--edge <host>", "Edge host", { default: DEFAULT_EDGE })
  .action(status);

// devperch dashboard — open the local dashboard (auto-opens during dev).
cli
  .command("dashboard", "Open the local dashboard")
  .option("--port <port>", "Dashboard port (defaults to the running session)")
  .action(dashboard);

// devperch login — authenticate this machine to the edge (device flow, §11).
cli
  .command("login", "Authenticate this machine to the edge")
  .option("--edge <host>", "Edge host", { default: DEFAULT_EDGE })
  .action(login);

// devperch whoami — current identity / owned projects.
cli
  .command("whoami", "Show current identity and owned projects")
  .option("--edge <host>", "Edge host", { default: DEFAULT_EDGE })
  .action(whoami);

// devperch config — print resolved config (slug, port, edge, wildcard).
cli
  .command("config", "Print resolved config")
  .option("--edge <host>", "Edge host", { default: DEFAULT_EDGE })
  .option("--json", "Emit machine-readable JSON")
  .action(config);

cli.help();
cli.version(VERSION);

async function main(): Promise<void> {
  try {
    cli.parse(process.argv, { run: false });
    await cli.runMatchedCommand();
  } catch (err) {
    error((err as Error).message);
    process.exitCode = 1;
  }
}

void main();
