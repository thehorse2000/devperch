import fs from "node:fs";
import path from "node:path";

import * as recast from "recast";
import * as tsParser from "recast/parsers/typescript.js";

import type { InjectedState } from "./types.js";
import { ensureLocalDir, findProjectRoot, localDir, readJson, writeJson } from "./util/paths.js";

/**
 * §8 — the Next.js integration layer. Everything here is done *idempotently and
 * reversibly*: every edit is written into a managed block, and the pristine file
 * contents are recorded in `.devperch/undo.json` so {@link restore} can put the
 * project back exactly as it was — even after a crash.
 */

export const MANAGED_START = "devperch:managed:start — do not edit; restored on exit";
export const MANAGED_END = "devperch:managed:end";

const CONFIG_CANDIDATES = [
  "next.config.ts",
  "next.config.mts",
  "next.config.mjs",
  "next.config.js",
  "next.config.cjs",
  "next.config.cts",
];

const b = recast.types.builders;

interface UndoEntry {
  path: string;
  /** Whether the file existed before we touched it. */
  existed: boolean;
  /** Pristine contents to restore, or null if the file did not exist. */
  original: string | null;
}

export interface Undo {
  entries: UndoEntry[];
  /** Extra files (e.g. wrapper backups) to delete on restore. */
  cleanup: string[];
}

export interface PatchNextConfigOptions {
  /** Public host, e.g. `blue-intelligence.devperch.com`. */
  host: string;
  wildcard: boolean;
  /** Project root; resolved from cwd if omitted. */
  root?: string;
}

// ---------------------------------------------------------------------------
// Undo persistence
// ---------------------------------------------------------------------------

function undoFile(root: string): string {
  return path.join(localDir(root), "undo.json");
}

function loadUndo(root: string): Undo {
  return readJson<Undo>(undoFile(root)) ?? { entries: [], cleanup: [] };
}

function saveUndo(root: string, undo: Undo): void {
  ensureLocalDir(root);
  writeJson(undoFile(root), undo);
}

/**
 * Record a pristine snapshot of `file` in the undo set, but only once — if we
 * already recorded it in a previous run, keep that (truly original) snapshot so
 * re-running `dev` on an already-patched file doesn't bake the managed block in.
 */
function recordOriginal(undo: Undo, file: string): UndoEntry {
  const existing = undo.entries.find((e) => e.path === file);
  if (existing) return existing;
  const existed = fs.existsSync(file);
  const entry: UndoEntry = {
    path: file,
    existed,
    original: existed ? fs.readFileSync(file, "utf8") : null,
  };
  undo.entries.push(entry);
  return entry;
}

// ---------------------------------------------------------------------------
// allowedDevOrigins (§8a)
// ---------------------------------------------------------------------------

/** Origins to allow-list: the host, plus `*.host` when wildcard mode is on (§6). */
export function originsFor(host: string, wildcard: boolean): string[] {
  return wildcard ? [host, `*.${host}`] : [host];
}

/**
 * AST-merge `allowedDevOrigins` into `next.config.*` inside a managed block,
 * preserving formatting via recast. Falls back to a generated wrapper config if
 * the config shape can't be merged. Returns an {@link Undo} (also persisted).
 */
export async function patchNextConfig(opts: PatchNextConfigOptions): Promise<Undo> {
  const root = opts.root ?? findProjectRoot();
  ensureLocalDir(root);
  const undo = loadUndo(root);
  const origins = originsFor(opts.host, opts.wildcard);

  const existingPath = CONFIG_CANDIDATES.map((c) => path.join(root, c)).find((p) =>
    fs.existsSync(p),
  );

  if (!existingPath) {
    // No config yet — create a minimal ESM one entirely inside a managed block.
    const target = path.join(root, "next.config.mjs");
    const entry = recordOriginal(undo, target);
    fs.writeFileSync(target, freshConfig(origins));
    saveUndo(root, undo);
    void entry;
    return undo;
  }

  const entry = recordOriginal(undo, existingPath);
  const pristine = entry.original ?? "";
  try {
    const merged = mergeAllowedDevOrigins(pristine, origins);
    fs.writeFileSync(existingPath, merged);
  } catch {
    // Un-mergeable shape → wrapper fallback (§8a).
    writeWrapperConfig(root, existingPath, pristine, origins, undo);
  }

  saveUndo(root, undo);
  return undo;
}

function freshConfig(origins: string[]): string {
  const arr = JSON.stringify(origins);
  return [
    `// ${MANAGED_START}`,
    "/** @type {import('next').NextConfig} */",
    `const nextConfig = { allowedDevOrigins: ${arr} };`,
    "export default nextConfig;",
    `// ${MANAGED_END}`,
    "",
  ].join("\n");
}

/**
 * Merge (or replace) an `allowedDevOrigins` property into the exported config
 * object literal. Throws if there is no mergeable object literal to target.
 */
export function mergeAllowedDevOrigins(source: string, origins: string[]): string {
  const ast = recast.parse(source, { parser: tsParser });
  const obj = findConfigObject(ast);
  if (!obj) throw new Error("no mergeable config object literal");

  // Drop any existing allowedDevOrigins so the operation is idempotent.
  obj.properties = obj.properties.filter(
    (p: any) => keyName(p) !== "allowedDevOrigins",
  );

  const value = b.arrayExpression(origins.map((o) => b.stringLiteral(o)));
  const prop: any = b.objectProperty(b.identifier("allowedDevOrigins"), value);
  prop.comments = [
    b.commentLine(` ${MANAGED_START}`, true, false),
    b.commentLine(` ${MANAGED_END}`, false, true),
  ];
  obj.properties.unshift(prop);

  return recast.print(ast).code;
}

/** Find the object literal that is the exported Next.js config, if any. */
function findConfigObject(ast: any): any | undefined {
  const body: any[] = ast.program?.body ?? ast.body ?? [];
  const consts = new Map<string, any>();
  for (const node of body) {
    if (node.type === "VariableDeclaration") {
      for (const d of node.declarations) {
        if (d.id?.type === "Identifier" && d.init?.type === "ObjectExpression") {
          consts.set(d.id.name, d.init);
        }
      }
    }
  }

  for (const node of body) {
    // export default { ... }  /  export default identifier
    if (node.type === "ExportDefaultDeclaration") {
      const decl = node.declaration;
      if (decl?.type === "ObjectExpression") return decl;
      if (decl?.type === "Identifier") return consts.get(decl.name);
    }
    // module.exports = { ... }  /  module.exports = identifier
    if (
      node.type === "ExpressionStatement" &&
      node.expression?.type === "AssignmentExpression" &&
      isModuleExports(node.expression.left)
    ) {
      const right = node.expression.right;
      if (right?.type === "ObjectExpression") return right;
      if (right?.type === "Identifier") return consts.get(right.name);
    }
  }
  return undefined;
}

function isModuleExports(node: any): boolean {
  return (
    node?.type === "MemberExpression" &&
    node.object?.type === "Identifier" &&
    node.object.name === "module" &&
    node.property?.type === "Identifier" &&
    node.property.name === "exports"
  );
}

function keyName(prop: any): string | undefined {
  if (prop?.type !== "ObjectProperty" && prop?.type !== "Property") return undefined;
  const key = prop.key;
  if (key?.type === "Identifier") return key.name;
  if (key?.type === "StringLiteral") return key.value;
  return undefined;
}

/**
 * Wrapper fallback (§8a): move the un-mergeable config aside and generate a
 * wrapper at the original path that imports and spreads it, adding
 * `allowedDevOrigins`. Reversible via the recorded backup + undo entry.
 */
function writeWrapperConfig(
  root: string,
  configPath: string,
  pristine: string,
  origins: string[],
  undo: Undo,
): void {
  const ext = path.extname(configPath);
  const esm = isEsm(configPath, root);
  const backup = path.join(root, `next.config.devperch-orig${ext}`);
  fs.writeFileSync(backup, pristine);
  undo.cleanup.push(backup);

  const importSpec = ext === ".ts" || ext === ".mts" || ext === ".cts"
    ? "./next.config.devperch-orig"
    : `./next.config.devperch-orig${ext}`;
  const arr = JSON.stringify(origins);

  const wrapper = esm
    ? [
        `// ${MANAGED_START}`,
        `import userConfig from "${importSpec}";`,
        `const merged = { ...userConfig, allowedDevOrigins: ${arr} };`,
        "export default merged;",
        `// ${MANAGED_END}`,
        "",
      ].join("\n")
    : [
        `// ${MANAGED_START}`,
        `const userConfig = require("${importSpec}");`,
        `module.exports = { ...userConfig, allowedDevOrigins: ${arr} };`,
        `// ${MANAGED_END}`,
        "",
      ].join("\n");

  fs.writeFileSync(configPath, wrapper);
}

function isEsm(configPath: string, root: string): boolean {
  const ext = path.extname(configPath);
  if (ext === ".mjs" || ext === ".mts" || ext === ".ts") return true;
  if (ext === ".cjs" || ext === ".cts") return false;
  // .js — depends on package.json "type"
  const pkg = readJson<{ type?: string }>(path.join(root, "package.json"));
  return pkg?.type === "module";
}

// ---------------------------------------------------------------------------
// Public base-URL env (§8c)
// ---------------------------------------------------------------------------

export interface WriteEnvOptions {
  root?: string;
}

/** Write `DEVPERCH_URL` / `NEXT_PUBLIC_APP_URL` into `.env.local`'s managed block. */
export async function writeEnv(
  vars: Record<string, string>,
  opts: WriteEnvOptions = {},
): Promise<void> {
  const root = opts.root ?? findProjectRoot();
  ensureLocalDir(root);
  const undo = loadUndo(root);
  const file = path.join(root, ".env.local");
  recordOriginal(undo, file);

  const original = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const stripped = stripManagedBlock(original, "#");
  const block = [
    `# ${MANAGED_START}`,
    ...Object.entries(vars).map(([k, v]) => `${k}=${v}`),
    `# ${MANAGED_END}`,
  ].join("\n");
  const next = stripped.trimEnd();
  fs.writeFileSync(file, (next ? next + "\n\n" : "") + block + "\n");
  saveUndo(root, undo);
}

/** Remove a previously written managed block (line-comment `#` or `//`). */
function stripManagedBlock(text: string, comment: "#" | "//"): string {
  const start = `${comment} ${MANAGED_START}`;
  const end = `${comment} ${MANAGED_END}`;
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let inBlock = false;
  for (const line of lines) {
    if (line.trim() === start) {
      inBlock = true;
      continue;
    }
    if (inBlock && line.trim() === end) {
      inBlock = false;
      continue;
    }
    if (!inBlock) out.push(line);
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Restore (§8, restore-on-exit)
// ---------------------------------------------------------------------------

/**
 * Revert every managed edit. Uses the persisted undo set as the source of truth
 * so it works even across process restarts / crashes.
 */
export async function restore(undo?: Undo, root: string = findProjectRoot()): Promise<void> {
  const persisted = loadUndo(root);
  const merged: Undo = {
    entries: mergeEntries(persisted.entries, undo?.entries ?? []),
    cleanup: [...new Set([...(persisted.cleanup ?? []), ...(undo?.cleanup ?? [])])],
  };

  for (const entry of merged.entries) {
    if (entry.existed && entry.original !== null) {
      fs.writeFileSync(entry.path, entry.original);
    } else if (fs.existsSync(entry.path)) {
      fs.rmSync(entry.path);
    }
  }
  for (const file of merged.cleanup) {
    if (fs.existsSync(file)) fs.rmSync(file);
  }

  const uf = undoFile(root);
  if (fs.existsSync(uf)) fs.rmSync(uf);
}

function mergeEntries(a: UndoEntry[], b: UndoEntry[]): UndoEntry[] {
  const byPath = new Map<string, UndoEntry>();
  for (const e of [...a, ...b]) if (!byPath.has(e.path)) byPath.set(e.path, e);
  return [...byPath.values()];
}

// ---------------------------------------------------------------------------
// Injected-state introspection (§10 "Injected state")
// ---------------------------------------------------------------------------

/** Report exactly what devperch has injected, for the dashboard transparency panel. */
export function readInjectedState(
  host: string,
  wildcard: boolean,
  root: string = findProjectRoot(),
): InjectedState {
  const env: Record<string, string> = {};
  const envFile = path.join(root, ".env.local");
  if (fs.existsSync(envFile)) {
    const block = extractManagedBlock(fs.readFileSync(envFile, "utf8"), "#");
    for (const line of block) {
      const eq = line.indexOf("=");
      if (eq > 0) env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
    }
  }
  return {
    allowedDevOrigins: originsFor(host, wildcard),
    csp: null, // dev-only CSP delta wiring lands with the proxy CSP rewrite (§8b)
    env,
  };
}

function extractManagedBlock(text: string, comment: "#" | "//"): string[] {
  const start = `${comment} ${MANAGED_START}`;
  const end = `${comment} ${MANAGED_END}`;
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let inBlock = false;
  for (const line of lines) {
    if (line.trim() === start) {
      inBlock = true;
      continue;
    }
    if (inBlock && line.trim() === end) break;
    if (inBlock && line.trim()) out.push(line.trim());
  }
  return out;
}
