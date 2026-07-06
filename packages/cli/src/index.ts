/**
 * Public API of the `devperch` package.
 *
 * The primary entry point is the CLI (`bin/devperch` → `dist/cli.js`), but the
 * building blocks are exported so the edge, tests, and downstream tooling can
 * reuse them programmatically. See ARCHITECTURE.md for the design.
 */

// Types (config files, dashboard contract) — §6, §10, §12.
export type {
  DevperchConfig,
  Credentials,
  Identity,
  Health,
  RequestLogEntry,
  InjectedState,
  DashboardState,
} from "./types.js";

// Identity resolution — §6.
export { loadIdentity, resolveKeyPath, isClaimed } from "./identity.js";
export type { LoadIdentityOptions } from "./identity.js";

// Machine auth — §11.
export { readMachineAuth, writeMachineAuth, maskToken } from "./auth.js";
export type { MachineAuth } from "./auth.js";

// Next.js integration layer — §8.
export {
  patchNextConfig,
  writeEnv,
  restore,
  readInjectedState,
  mergeAllowedDevOrigins,
  originsFor,
  MANAGED_START,
  MANAGED_END,
} from "./nextjs.js";
export type { Undo, PatchNextConfigOptions, WriteEnvOptions } from "./nextjs.js";

// Inspect-proxy — §5, §9.1.
export { startInspectProxy } from "./proxy.js";
export type { InspectProxy, StartInspectProxyOptions } from "./proxy.js";

// v1 SSH transport — §7.1.
export { openSshTunnel } from "./tunnel/ssh.js";
export type { SshTunnel, OpenSshTunnelOptions, TunnelStatus } from "./tunnel/ssh.js";

// Dashboard server — §10.
export { startDashboard } from "./dashboard.js";
export type { StartDashboardOptions, DashboardServer } from "./dashboard.js";

// Commands (usable programmatically) — §9.
export { runDev } from "./commands/dev.js";
export type { DevOptions } from "./commands/dev.js";
export { claim } from "./commands/claim.js";
export type { ClaimOptions } from "./commands/claim.js";
export { status } from "./commands/status.js";
export { dashboard } from "./commands/dashboard.js";
export { login } from "./commands/login.js";
export { whoami } from "./commands/whoami.js";
export { config } from "./commands/config.js";
