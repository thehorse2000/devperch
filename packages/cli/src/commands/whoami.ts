import path from "node:path";

import { maskToken, readMachineAuth } from "../auth.js";
import type { DevperchConfig } from "../types.js";
import { findProjectRoot, readJson } from "../util/paths.js";
import { bold, cyan, dim, info, warn } from "../util/log.js";

export interface WhoamiOptions {
  edge: string;
}

/** Shape of `GET /api/projects` on the edge (best-effort; degrades if absent). */
interface OwnedProject {
  slug: string;
  projectId: string;
  wildcard?: boolean;
}

/**
 * §9 — `devperch whoami`: show the machine identity established by
 * `devperch login`, the current project's committed identity (if any), and the
 * owner's projects as reported by the edge.
 */
export async function whoami(opts: WhoamiOptions): Promise<void> {
  const auth = readMachineAuth();

  if (!auth) {
    warn(`not logged in — run ${bold("devperch login")} to authenticate this machine.`);
  } else {
    info(`logged in as ${bold(auth.handle)}`);
    console.log(`   ${dim("edge")}   ${auth.edge}`);
    console.log(`   ${dim("token")}  ${maskToken(auth.token)}`);
    if (auth.keyId) console.log(`   ${dim("keyId")}  ${auth.keyId}`);
  }

  // Current project identity, if we're inside a claimed repo.
  const root = findProjectRoot();
  const config = readJson<DevperchConfig>(path.join(root, "devperch.json"));
  if (config) {
    console.log("");
    info("current project");
    console.log(`   ${dim("slug")}       ${bold(config.slug)} → ${cyan(`https://${config.slug}.${config.edge}`)}`);
    console.log(`   ${dim("projectId")}  ${config.projectId}`);
  }

  // Owned projects from the edge (optional; the endpoint may not exist in v1).
  if (auth) {
    const projects = await fetchOwnedProjects(auth.edge, auth.token);
    if (projects && projects.length) {
      console.log("");
      info(`owned projects (${projects.length})`);
      for (const p of projects) {
        console.log(`   ${dim("•")} ${bold(p.slug)}  ${dim(p.projectId)}${p.wildcard ? dim("  *wildcard") : ""}`);
      }
    }
  }
}

async function fetchOwnedProjects(edge: string, token: string): Promise<OwnedProject[] | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`https://${edge}/api/projects`, {
      headers: { authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) return undefined;
    return (await res.json()) as OwnedProject[];
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
