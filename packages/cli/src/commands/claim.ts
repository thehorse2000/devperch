import fs from "node:fs";
import path from "node:path";

import { execa } from "execa";

import type { Credentials, DevperchConfig } from "../types.js";
import { resolveKeyPath } from "../identity.js";
import {
  ensureGitignore,
  ensureLocalDir,
  findProjectRoot,
  readJson,
  writeJson,
} from "../util/paths.js";
import { newKeyId, newProjectId, newToken, slugify } from "../util/slug.js";
import { bold, cyan, dim, info, success, warn } from "../util/log.js";

export interface ClaimOptions {
  slug?: string;
  edge?: string;
  wildcard?: boolean;
  port?: string;
  command?: string;
}

/**
 * §6 — reserve this project's slug and persist identity:
 *   - `devperch.json`            (committed, no secrets)
 *   - `.devperch/credentials.json` (gitignored owner token + key id)
 *   - `.devperch/id_ed25519`     (project keypair registered to the edge, §7.1)
 *
 * In v1 the edge is sish-style; registering the public key with the edge happens
 * out-of-band (see `docs/edge-deployment.md`). `devperch login` will automate it.
 */
export async function claim(opts: ClaimOptions = {}): Promise<void> {
  const root = findProjectRoot();
  const configPath = path.join(root, "devperch.json");
  ensureLocalDir(root);
  ensureGitignore(root);

  const existing = readJson<DevperchConfig>(configPath);
  const pkg = readJson<{ name?: string }>(path.join(root, "package.json"));
  const edge = opts.edge ?? existing?.edge ?? "devperch.com";
  const slug =
    opts.slug ?? existing?.slug ?? (pkg?.name ? slugify(pkg.name) : path.basename(root));

  // 1) Project keypair (§11).
  const keyPath = resolveKeyPath(root);
  await ensureKeypair(keyPath, `devperch:${slug}`);

  // 2) Identity file — committed. This is what makes the URL survive git clone.
  const config: DevperchConfig = {
    slug,
    projectId: existing?.projectId ?? newProjectId(),
    framework: existing?.framework ?? "next",
    devCommand: opts.command ?? existing?.devCommand ?? "next dev",
    port: Number(opts.port ?? existing?.port ?? 3000),
    wildcard: opts.wildcard ?? existing?.wildcard ?? false,
    edge,
  };
  writeJson(configPath, config);

  // 3) Owner credentials — gitignored, per-machine.
  const credsPath = path.join(root, ".devperch", "credentials.json");
  if (!fs.existsSync(credsPath)) {
    const creds: Credentials = { token: newToken(), keyId: newKeyId() };
    writeJson(credsPath, creds);
  }

  success(`claimed ${bold(config.slug)} → ${cyan(`https://${config.slug}.${edge}`)}`);
  info(`wrote ${bold("devperch.json")} ${dim("(commit this)")}`);
  info(`wrote ${bold(".devperch/credentials.json")} ${dim("(gitignored)")}`);
  console.log("");
  info("next steps:");
  console.log(`   ${dim("1.")} git add devperch.json && git commit -m "devperch: claim ${config.slug}"`);
  console.log(`   ${dim("2.")} devperch login   ${dim("# authorize this machine + register the key with the edge")}`);
  console.log(`   ${dim("3.")} devperch dev`);
}

/** Generate an ed25519 keypair with `ssh-keygen` if one doesn't exist yet. */
async function ensureKeypair(keyPath: string, comment: string): Promise<void> {
  if (fs.existsSync(keyPath) && fs.existsSync(`${keyPath}.pub`)) return;
  const result = await execa(
    "ssh-keygen",
    ["-t", "ed25519", "-N", "", "-C", comment, "-f", keyPath],
    { reject: false, stdio: "ignore" },
  );
  if (result.exitCode !== 0) {
    warn(
      `could not run ssh-keygen — create a key manually at ${keyPath} before ${bold("devperch dev")}.`,
    );
    return;
  }
  fs.chmodSync(keyPath, 0o600);
  info(`generated project keypair ${dim(keyPath)}`);
}
