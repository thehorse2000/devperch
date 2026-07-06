/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional base URL for the CLI dashboard API (defaults to same-origin). */
  readonly VITE_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
