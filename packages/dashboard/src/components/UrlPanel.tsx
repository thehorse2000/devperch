import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";

import type { DashboardState } from "../types";

/**
 * §10 "URL + QR" — big, tap-to-copy public URL with a QR for opening on a
 * phone, plus wildcard / anonymous hints.
 */
export function UrlPanel({ state }: { state: DashboardState }) {
  const [copied, setCopied] = useState(false);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(state.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard unavailable (insecure context) — ignore
    }
  };

  return (
    <section className="panel">
      <h2>Public URL</h2>
      <div className="url-line">
        <div className="qr">
          <QRCodeSVG value={state.url} size={104} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div
            className="url"
            role="button"
            tabIndex={0}
            title="Click to copy"
            onClick={copy}
            onKeyDown={(e) => e.key === "Enter" && copy()}
          >
            {state.url}
          </div>
          <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: "wrap" }}>
            <button className="small" onClick={copy}>
              {copied ? "Copied ✓" : "Copy"}
            </button>
            <a href={state.url} target="_blank" rel="noreferrer">
              <button className="small">Open ↗</button>
            </a>
            {state.wildcard && <span className="badge wildcard">wildcard *.{state.slug}</span>}
            {state.anonymous && <span className="badge anon">anonymous</span>}
          </div>
          {state.wildcard && (
            <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>
              Tenant subdomains resolve, e.g.{" "}
              <code>clinic-a.{state.slug}.{state.edge}</code>
            </div>
          )}
          {state.anonymous && (
            <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>
              Random slug, nothing persisted. Run <code>devperch claim</code> to keep this URL.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
