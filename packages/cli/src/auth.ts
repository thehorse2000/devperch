import path from "node:path";

import { ensureGlobalDir, globalDir, readJson, writeJson } from "./util/paths.js";

/**
 * Per-machine authentication written by `devperch login` (§11, device flow).
 * Stored in `~/.devperch/auth.json` — this is the machine identity, distinct
 * from a project's `.devperch/credentials.json` (which is the per-project owner
 * token that authorizes binding one specific slug).
 */
export interface MachineAuth {
  /** Owner-scoped access token (`dvp_live_…`). */
  token: string;
  /** Human handle for the authenticated owner. */
  handle: string;
  /** Edge host this token is valid against. */
  edge: string;
  /** Key id registered with the edge, if any. */
  keyId?: string;
  /** Epoch millis the login completed. */
  loggedInAt: number;
}

function authFile(): string {
  return path.join(globalDir(), "auth.json");
}

/** Read the machine auth, or `undefined` if this machine has never logged in. */
export function readMachineAuth(): MachineAuth | undefined {
  return readJson<MachineAuth>(authFile());
}

/** Persist the machine auth to `~/.devperch/auth.json`. */
export function writeMachineAuth(auth: MachineAuth): void {
  ensureGlobalDir();
  writeJson(authFile(), auth);
}

/** Mask a token for display, keeping only a recognizable prefix/suffix. */
export function maskToken(token: string): string {
  if (token.length <= 12) return "•".repeat(token.length);
  return `${token.slice(0, 9)}…${token.slice(-4)}`;
}
