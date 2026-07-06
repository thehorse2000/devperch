import type { Health } from "../types";
import { ago, healthDot } from "../format";

const TUNNEL_LABEL: Record<string, string> = {
  connecting: "connecting…",
  connected: "connected",
  disconnected: "disconnected",
};

const HMR_LABEL: Record<string, string> = {
  alive: "Fast Refresh live",
  dead: "socket closed",
  unknown: "no client yet",
};

/**
 * §10 "Health" — is the tunnel connected? Is the HMR `wss` socket alive? When
 * did it last reconnect? This is the "why is Fast Refresh dead" answer, made
 * visible (§8b).
 */
export function HealthPanel({ health, now }: { health: Health; now: number }) {
  return (
    <section className="panel">
      <h2>Health</h2>

      <div className="health-item">
        <span className={healthDot(health.tunnel)} />
        <span className="label">Reverse tunnel</span>
        <span className="value">{TUNNEL_LABEL[health.tunnel] ?? health.tunnel}</span>
      </div>

      <div className="health-item">
        <span className={healthDot(health.hmr)} />
        <span className="label">HMR socket (wss)</span>
        <span className="value">{HMR_LABEL[health.hmr] ?? health.hmr}</span>
      </div>

      <div className="health-item">
        <span className="dot" style={{ background: "transparent" }} />
        <span className="label muted">Reconnects</span>
        <span className="value">
          {health.reconnects}
          {health.lastReconnect ? ` · last ${ago(health.lastReconnect, now)}` : ""}
        </span>
      </div>
    </section>
  );
}
