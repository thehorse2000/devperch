import type { InjectedState } from "../types";

/**
 * §10 "Injected state" — exactly what devperch wrote (§8): the
 * `allowedDevOrigins` it merged, the dev-only CSP `connect-src` delta, and the
 * env vars. Transparency = trust.
 */
export function InjectedStatePanel({ injected }: { injected: InjectedState }) {
  const envEntries = Object.entries(injected.env);

  return (
    <section className="panel">
      <h2>Injected state</h2>

      <div className="subhead">allowedDevOrigins (next.config)</div>
      {injected.allowedDevOrigins.length > 0 ? (
        <div className="tag-list">
          {injected.allowedDevOrigins.map((o) => (
            <span className="tag" key={o}>
              {o}
            </span>
          ))}
        </div>
      ) : (
        <div className="muted" style={{ fontSize: 12 }}>
          none merged
        </div>
      )}

      <div className="subhead">CSP connect-src (dev only)</div>
      {injected.csp ? (
        <pre className="block">{injected.csp}</pre>
      ) : (
        <div className="muted" style={{ fontSize: 12 }}>
          app sets no CSP — nothing added
        </div>
      )}

      <div className="subhead">.env.local (managed block)</div>
      {envEntries.length > 0 ? (
        <div className="kv">
          {envEntries.map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <span className="k">{k}</span>
              <span>{v}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="muted" style={{ fontSize: 12 }}>
          no env written
        </div>
      )}
    </section>
  );
}
