import { useEffect, useState } from "react";

import { usePolling } from "./usePolling";
import type { RequestLogEntry } from "./types";
import { UrlPanel } from "./components/UrlPanel";
import { HealthPanel } from "./components/HealthPanel";
import { RequestsPanel } from "./components/RequestsPanel";
import { ReplayPanel } from "./components/ReplayPanel";
import { InjectedStatePanel } from "./components/InjectedStatePanel";

/**
 * devperch local dashboard (ARCHITECTURE.md §10). Polls the CLI's `/api/state`
 * (which wraps the inspect-proxy ring buffer) and renders the five panels:
 * URL+QR, Health, Requests, Replay, Injected state.
 */
export function App() {
  const { state, ready, error } = usePolling(1000);
  const [selected, setSelected] = useState<RequestLogEntry | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!ready || !state) {
    return (
      <div className="empty" style={{ paddingTop: 80 }}>
        {error
          ? `Waiting for devperch dev… (${error})`
          : "Connecting to devperch dev…"}
      </div>
    );
  }

  return (
    <>
      <header className="app-header">
        <div className="row">
          <h1>⬡ devperch</h1>
          <span className="sub">{state.slug}.{state.edge}</span>
        </div>
        <span className="sub">dashboard :4040</span>
      </header>

      {error && (
        <div className="disconnected-banner">
          Lost contact with devperch dev — showing last known state. ({error})
        </div>
      )}

      <main className="grid">
        <UrlPanel state={state} />
        <HealthPanel health={state.health} now={now} />
        <RequestsPanel
          requests={state.requests}
          selectedId={selected?.id ?? null}
          onSelect={setSelected}
        />
        <ReplayPanel selected={selected} />
        <InjectedStatePanel injected={state.injected} />
      </main>
    </>
  );
}
