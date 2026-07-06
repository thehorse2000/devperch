// Ambient declarations for dependencies that ship without their own types.

declare module "qrcode-terminal" {
  interface GenerateOptions {
    small?: boolean;
  }
  const qrcode: {
    generate(input: string, options?: GenerateOptions, callback?: (output: string) => void): void;
    setErrorLevel(level: "L" | "M" | "Q" | "H"): void;
  };
  export default qrcode;
}

// recast ships parser adapters as separate entry points without bundled types.
// The typescript adapter parses plain JS, ESM, TSX and TS configs alike.
declare module "recast/parsers/typescript.js" {
  export function parse(source: string, options?: unknown): unknown;
}
