import { useMemo, useState } from "react";

import type { RequestLogEntry } from "../types";
import { clock, statusClass } from "../format";

interface Props {
  requests: RequestLogEntry[];
  selectedId: string | null;
  onSelect: (entry: RequestLogEntry) => void;
}

/**
 * §10 "Requests" — live method/path/status/latency stream (ngrok-inspector
 * style), filterable. Newest first; click a row to load it into Replay.
 */
export function RequestsPanel({ requests, selectedId, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [method, setMethod] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const methods = useMemo(
    () => Array.from(new Set(requests.map((r) => r.method))).sort(),
    [requests],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return requests
      .filter((r) => (method ? r.method === method : true))
      .filter((r) => (statusFilter ? String(r.status).startsWith(statusFilter) : true))
      .filter((r) => (q ? r.url.toLowerCase().includes(q) : true))
      .slice()
      .reverse();
  }, [requests, query, method, statusFilter]);

  return (
    <section className="panel col-span">
      <div className="row spread" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Requests</h2>
        <span className="muted" style={{ fontSize: 12 }}>
          {rows.length} shown · {requests.length} captured
        </span>
      </div>

      <div className="filters">
        <input
          placeholder="filter by path…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">any method</option>
          {methods.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">any status</option>
          <option value="2">2xx</option>
          <option value="3">3xx</option>
          <option value="4">4xx</option>
          <option value="5">5xx</option>
        </select>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 70 }}>time</th>
              <th style={{ width: 64 }}>method</th>
              <th>path</th>
              <th style={{ width: 56 }}>status</th>
              <th style={{ width: 64 }}>latency</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className={r.id === selectedId ? "selected" : ""}
                onClick={() => onSelect(r)}
              >
                <td className="muted">{clock(r.ts)}</td>
                <td className="method">{r.method}</td>
                <td className="path" title={r.url}>
                  {r.url}
                </td>
                <td className={statusClass(r.status)}>{r.status}</td>
                <td className="muted">{r.ms}ms</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="empty">
            {requests.length === 0
              ? "No requests yet — hit your URL to see traffic."
              : "No requests match the current filters."}
          </div>
        )}
      </div>
    </section>
  );
}
