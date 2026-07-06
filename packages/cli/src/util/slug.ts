import crypto from "node:crypto";

/**
 * Turn an arbitrary string (usually `package.json#name`) into a DNS-safe slug.
 * Strips scopes, lowercases, collapses non-alphanumerics to single dashes.
 */
export function slugify(input: string): string {
  return (
    input
      .replace(/^@[^/]+\//, "") // drop npm scope
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "app"
  );
}

const ADJECTIVES = [
  "brave",
  "calm",
  "clever",
  "eager",
  "fuzzy",
  "gentle",
  "jolly",
  "keen",
  "lucky",
  "mellow",
  "nimble",
  "plucky",
  "quiet",
  "swift",
  "witty",
  "zesty",
];

const ANIMALS = [
  "catfish",
  "otter",
  "falcon",
  "gecko",
  "heron",
  "ibex",
  "koala",
  "lemur",
  "marten",
  "narwhal",
  "puffin",
  "quokka",
  "raven",
  "shrew",
  "tapir",
  "walrus",
];

function pick<T>(list: T[]): T {
  return list[crypto.randomInt(list.length)]!;
}

/**
 * Anonymous slug per §6, e.g. `brave-catfish-98`. Used when no `devperch.json`
 * is committed so the URL works immediately with nothing persisted.
 */
export function anonymousSlug(): string {
  const n = crypto.randomInt(10, 100);
  return `${pick(ADJECTIVES)}-${pick(ANIMALS)}-${n}`;
}

/** Random `projectId` like `prj_9f2a7c1e` (§6). */
export function newProjectId(): string {
  return `prj_${crypto.randomBytes(4).toString("hex")}`;
}

/** Random owner token like `dvp_live_3b9c…` (§6). */
export function newToken(): string {
  return `dvp_live_${crypto.randomBytes(16).toString("hex")}`;
}

/** Random key id like `key_a1b2` (§6). */
export function newKeyId(): string {
  return `key_${crypto.randomBytes(2).toString("hex")}`;
}
