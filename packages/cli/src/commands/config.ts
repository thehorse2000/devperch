import { loadIdentity } from "../identity.js";
import { bold, cyan, dim, info } from "../util/log.js";

export interface ConfigOptions {
  edge: string;
  /** Emit machine-readable JSON instead of the human table. */
  json?: boolean;
}

/**
 * §9 — `devperch config`: print the resolved configuration (slug, port, edge,
 * wildcard) after applying the §6 resolution order. `--json` emits the same data
 * for scripting.
 */
export async function config(opts: ConfigOptions): Promise<void> {
  const id = await loadIdentity({ edge: opts.edge });
  const host = `${id.slug}.${id.edge}`;

  const resolved = {
    slug: id.slug,
    projectId: id.projectId ?? null,
    framework: id.framework,
    devCommand: id.devCommand ?? "next dev",
    port: id.port ?? 3000,
    wildcard: id.wildcard,
    edge: id.edge,
    url: `https://${host}`,
    anonymous: id.anonymous,
  };

  if (opts.json) {
    console.log(JSON.stringify(resolved, null, 2));
    return;
  }

  info("resolved config");
  const pad = (k: string): string => dim(k.padEnd(11));
  console.log(`   ${pad("slug")}${bold(resolved.slug)}`);
  console.log(`   ${pad("url")}${cyan(resolved.url)}`);
  console.log(`   ${pad("edge")}${resolved.edge}`);
  console.log(`   ${pad("port")}${resolved.port}`);
  console.log(`   ${pad("framework")}${resolved.framework}`);
  console.log(`   ${pad("devCommand")}${resolved.devCommand}`);
  console.log(`   ${pad("wildcard")}${resolved.wildcard}`);
  console.log(`   ${pad("projectId")}${resolved.projectId ?? dim("(anonymous)")}`);
}
