/* Tiny logging helpers. No dependency — keep the CLI startup fast. */

const GLYPH = "⬡";

const supportsColor = (): boolean =>
  process.stdout.isTTY === true && process.env.NO_COLOR === undefined;

function paint(code: number, s: string): string {
  return supportsColor() ? `[${code}m${s}[0m` : s;
}

export const dim = (s: string): string => paint(2, s);
export const bold = (s: string): string => paint(1, s);
export const green = (s: string): string => paint(32, s);
export const red = (s: string): string => paint(31, s);
export const yellow = (s: string): string => paint(33, s);
export const cyan = (s: string): string => paint(36, s);

export function info(msg: string): void {
  console.log(`${cyan(GLYPH)} ${msg}`);
}

export function success(msg: string): void {
  console.log(`${green(GLYPH)} ${msg}`);
}

export function warn(msg: string): void {
  console.warn(`${yellow(GLYPH)} ${msg}`);
}

export function error(msg: string): void {
  console.error(`${red(GLYPH)} ${msg}`);
}

export function banner(lines: string[]): void {
  console.log("");
  for (const line of lines) console.log(`  ${line}`);
  console.log("");
}
