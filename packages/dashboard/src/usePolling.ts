import { useEffect, useRef, useState } from "react";

import { fetchState } from "./api";
import type { DashboardState } from "./types";

export interface PollResult {
  state: DashboardState | null;
  /** True once the first successful fetch lands. */
  ready: boolean;
  /** Last fetch error message, or null when the last poll succeeded. */
  error: string | null;
}

/**
 * Poll `GET /api/state` on an interval (§10 — the dashboard reads the
 * inspect-proxy ring buffer live). Keeps the last good snapshot on transient
 * errors so the UI doesn't flash empty when `devperch dev` is momentarily busy.
 */
export function usePolling(intervalMs = 1000): PollResult {
  const [state, setState] = useState<DashboardState | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const tick = async (): Promise<void> => {
      try {
        const next = await fetchState(controller.signal);
        if (!mounted.current) return;
        setState(next);
        setReady(true);
        setError(null);
      } catch (err) {
        if (!mounted.current || controller.signal.aborted) return;
        setError((err as Error).message);
      } finally {
        if (mounted.current) timer = setTimeout(tick, intervalMs);
      }
    };

    void tick();

    return () => {
      mounted.current = false;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [intervalMs]);

  return { state, ready, error };
}
