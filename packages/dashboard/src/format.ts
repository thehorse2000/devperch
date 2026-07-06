/** Small formatting helpers shared across panels. */

/** CSS class for an HTTP status code, coloring by class (2xx/3xx/4xx/5xx). */
export function statusClass(status: number): string {
  if (status >= 500) return "status-5";
  if (status >= 400) return "status-4";
  if (status >= 300) return "status-3";
  if (status >= 200) return "status-2";
  return "";
}

/** Health-dot class from a status string. */
export function healthDot(state: string): string {
  if (state === "connected" || state === "alive") return "dot ok";
  if (state === "disconnected" || state === "dead") return "dot bad";
  return "dot warn";
}

/** Compact "12s ago" style relative time. */
export function ago(ts: number, now: number): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 1) return "now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ago`;
}

/** Clock time HH:MM:SS for a timestamp. */
export function clock(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour12: false });
}
