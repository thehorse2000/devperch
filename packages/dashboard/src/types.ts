/**
 * Dashboard-side mirror of the CLI's dashboard contract (ARCHITECTURE.md §10).
 * Kept in sync with `packages/cli/src/types.ts` — the shape served at
 * `GET /api/state`.
 */

export type TunnelStatus = "connecting" | "connected" | "disconnected";
export type HmrStatus = "alive" | "dead" | "unknown";

/** Health of the reverse tunnel + HMR socket (§10 "Health"). */
export interface Health {
  tunnel: TunnelStatus;
  hmr: HmrStatus;
  lastReconnect: number | null;
  reconnects: number;
}

/** One captured request/response pair in the inspect-proxy ring buffer (§5, §10). */
export interface RequestLogEntry {
  id: string;
  ts: number;
  method: string;
  url: string;
  status: number;
  ms: number;
  reqHeaders: Record<string, string | string[] | undefined>;
  contentType?: string;
}

/** Exactly what devperch injected into the project (§8, §10 "Injected state"). */
export interface InjectedState {
  allowedDevOrigins: string[];
  csp: string | null;
  env: Record<string, string>;
}

/** Payload served at `GET /api/state`. */
export interface DashboardState {
  url: string;
  slug: string;
  edge: string;
  wildcard: boolean;
  anonymous: boolean;
  health: Health;
  requests: RequestLogEntry[];
  injected: InjectedState;
}

/** Result of `POST /api/replay` (§10 "Replay"). */
export interface ReplayResult {
  status: number;
  ms: number;
}
