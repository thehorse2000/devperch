import type { DashboardState, ReplayResult } from "./types";

/**
 * Thin client for the CLI's dashboard API, which wraps the inspect-proxy ring
 * buffer (ARCHITECTURE.md §5, §10). Requests are same-origin in production
 * (the CLI serves the built app on :4040); `vite.config.ts` proxies `/api`
 * during local UI development.
 */

const BASE = import.meta.env.VITE_API_BASE ?? "";

/** Fetch the current dashboard snapshot (URL, health, requests, injected state). */
export async function fetchState(signal?: AbortSignal): Promise<DashboardState> {
  const res = await fetch(`${BASE}/api/state`, {
    signal,
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`GET /api/state → ${res.status}`);
  return (await res.json()) as DashboardState;
}

/** Re-send a captured request to `next dev` (§10 "Replay"). */
export async function replayRequest(id: string): Promise<ReplayResult> {
  const res = await fetch(`${BASE}/api/replay`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id }),
  });
  const body = (await res.json()) as ReplayResult & { error?: string };
  if (!res.ok || body.error) throw new Error(body.error ?? `replay → ${res.status}`);
  return body;
}
