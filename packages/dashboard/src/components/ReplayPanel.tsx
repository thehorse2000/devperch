import { useState } from "react";

import type { RequestLogEntry } from "../types";
import { replayRequest } from "../api";
import { clock, statusClass } from "../format";

interface ReplayLine {
  key: string;
  method: string;
  url: string;
  status: number;
  ms: number;
  at: number;
}

/**
 * §10 "Replay" — re-send a captured request to `next dev` (portr-style),
 * invaluable for webhook debugging without re-triggering the provider. v1
 * replays the method, path, and headers (no body — see docs/nextjs-integration).
 */
export function ReplayPanel({ selected }: { selected: RequestLogEntry | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<ReplayLine[]>([]);

  const doReplay = async (): Promise<void> => {
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await replayRequest(selected.id);
      setLines((prev) =>
        [
          {
            key: `${selected.id}-${Date.now()}`,
            method: selected.method,
            url: selected.url,
            status: res.status,
            ms: res.ms,
            at: Date.now(),
          },
          ...prev,
        ].slice(0, 12),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2>Replay</h2>

      {selected ? (
        <>
          <div className="replay-target">
            <span className="method">{selected.method}</span> {selected.url}
          </div>
          <div className="row" style={{ marginTop: 10, gap: 10 }}>
            <button onClick={doReplay} disabled={busy}>
              {busy ? "Replaying…" : "Replay request"}
            </button>
            <span className="muted" style={{ fontSize: 12 }}>
              re-sends to next dev · no body in v1
            </span>
          </div>
        </>
      ) : (
        <div className="muted" style={{ fontSize: 13 }}>
          Select a request from the list to replay it.
        </div>
      )}

      {error && (
        <div className="status-5" style={{ marginTop: 10, fontSize: 12 }}>
          {error}
        </div>
      )}

      {lines.length > 0 && (
        <div className="replay-log">
          <div className="subhead">Replay history</div>
          {lines.map((l) => (
            <div className="line" key={l.key}>
              <span>{clock(l.at)}</span>
              <span className="method">{l.method}</span>
              <span className={statusClass(l.status)}>{l.status}</span>
              <span>{l.ms}ms</span>
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {l.url}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
