import fs from "node:fs";
import path from "node:path";

import type { Credentials, DevperchConfig, Identity } from "./types.js";
import { findProjectRoot, localDir, readJson } from "./util/paths.js";
import { anonymousSlug, slugify } from "./util/slug.js";

export interface LoadIdentityOptions {
  edge: string;
  /** Where to start resolving from. Defaults to `process.cwd()`. */
  cwd?: string;
}

/**
 * Resolve the identity for a session, implementing the resolution order in §6:
 *
 *   1. `devperch.json` present  → use its committed identity + local credentials.
 *   2. No `devperch.json`       → anonymous mode: a random slug, nothing persisted.
 *
 * `.devperch/credentials.json` (gitignored) supplies the owner token; its absence
 * simply means we cannot bind a persistent slug and fall back to anonymous.
 */
export async function loadIdentity(opts: LoadIdentityOptions): Promise<Identity> {
  const root = findProjectRoot(opts.cwd);
  const config = readJson<DevperchConfig>(path.join(root, "devperch.json"));
  const creds = readJson<Credentials>(path.join(localDir(root), "credentials.json"));
  const keyPath = resolveKeyPath(root);

  if (config) {
    return {
      slug: config.slug,
      projectId: config.projectId,
      framework: config.framework ?? "next",
      devCommand: config.devCommand ?? "next dev",
      port: config.port,
      wildcard: config.wildcard ?? false,
      edge: config.edge ?? opts.edge,
      token: creds?.token,
      keyId: creds?.keyId,
      keyPath,
      root,
      anonymous: creds?.token === undefined,
    };
  }

  // Anonymous mode (§6, step 2). Suggest a slug derived from package.json#name so
  // a later `devperch claim` has a sensible default, but nothing is persisted.
  const pkg = readJson<{ name?: string }>(path.join(root, "package.json"));
  const suggested = pkg?.name ? slugify(pkg.name) : undefined;
  return {
    slug: suggested ?? anonymousSlug(),
    framework: detectFramework(root),
    devCommand: "next dev",
    wildcard: false,
    edge: opts.edge,
    keyPath,
    root,
    anonymous: true,
  };
}

/**
 * Path to the per-project SSH private key used for the reverse tunnel (§7.1).
 * Prefers `.devperch/id_ed25519`, then a legacy `~/.ssh/id_ed25519` if present,
 * else returns the project path (created by `devperch claim`).
 */
export function resolveKeyPath(root: string): string {
  return path.join(localDir(root), "id_ed25519");
}

/** Best-effort framework detection for the identity summary. */
function detectFramework(root: string): string {
  const pkg = readJson<{
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  }>(path.join(root, "package.json"));
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  if (deps["next"]) return "next";
  if (deps["vite"]) return "vite";
  if (deps["@remix-run/dev"]) return "remix";
  if (deps["astro"]) return "astro";
  return "next";
}

/** True if the project has a committed `devperch.json`. */
export function isClaimed(root: string): boolean {
  return fs.existsSync(path.join(root, "devperch.json"));
}
