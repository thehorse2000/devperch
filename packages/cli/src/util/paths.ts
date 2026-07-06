import fs from "node:fs";
import path from "node:path";
import os from "node:os";

/**
 * Walk up from `start` looking for a project root — the nearest directory that
 * contains a `devperch.json` or a `package.json`. Falls back to `start`.
 */
export function findProjectRoot(start: string = process.cwd()): string {
  let dir = path.resolve(start);
  const { root } = path.parse(dir);
  while (true) {
    if (
      fs.existsSync(path.join(dir, "devperch.json")) ||
      fs.existsSync(path.join(dir, "package.json"))
    ) {
      return dir;
    }
    if (dir === root) return path.resolve(start);
    dir = path.dirname(dir);
  }
}

/** Per-project local state directory (gitignored). Holds credentials + keys (§6). */
export function localDir(root: string): string {
  return path.join(root, ".devperch");
}

/** Ensure the `.devperch/` directory exists and return its path. */
export function ensureLocalDir(root: string): string {
  const dir = localDir(root);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Global (per-user) config dir for machine identity — `~/.devperch`. */
export function globalDir(): string {
  return path.join(os.homedir(), ".devperch");
}

export function ensureGlobalDir(): string {
  const dir = globalDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Read + parse a JSON file, or return `undefined` if it does not exist. */
export function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

/** Write a JSON file with a trailing newline. */
export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

/**
 * Ensure `.gitignore` at `root` ignores `.devperch/` (§6: "devperch init adds
 * `.devperch/` to `.gitignore` automatically"). Idempotent.
 */
export function ensureGitignore(root: string): void {
  const file = path.join(root, ".gitignore");
  const entry = ".devperch/";
  let contents = "";
  try {
    contents = fs.readFileSync(file, "utf8");
  } catch {
    // no .gitignore yet
  }
  const lines = contents.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes(entry) || lines.includes(".devperch")) return;
  const suffix = contents.length && !contents.endsWith("\n") ? "\n" : "";
  fs.appendFileSync(file, `${suffix}\n# devperch local machine state\n${entry}\n`);
}
