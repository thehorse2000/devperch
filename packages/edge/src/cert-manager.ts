import fs from "node:fs";
import tls from "node:tls";

/**
 * §7.3 — wildcard certificate lifecycle for `*.<domain>`.
 *
 * The production path is **Let's Encrypt via DNS-01** (the only ACME challenge
 * that can issue a wildcard). DNS-01 requires publishing a `_acme-challenge`
 * TXT record, so it needs a DNS-provider credential — that provisioning is
 * intentionally a stub here (implement {@link CertManager.ensureWildcard} against
 * your DNS provider, or run the cert sidecar from `docs/edge-deployment.md`).
 *
 * At runtime the manager loads a PEM cert/key pair from disk and answers TLS
 * SNI lookups. If no pair is configured the edge can still run HTTP-only (e.g.
 * behind a TLS-terminating load balancer) — see {@link CertManager.hasContext}.
 */

export interface CertManagerOptions {
  /** Apex domain; the wildcard cert covers `*.<domain>` and `<domain>`. */
  domain: string;
  /** PEM certificate chain path (defaults to `DEVPERCH_TLS_CERT`). */
  certPath?: string;
  /** PEM private key path (defaults to `DEVPERCH_TLS_KEY`). */
  keyPath?: string;
  /**
   * DNS-01 provisioning hook. Given the ACME challenge, publish the TXT record
   * and resolve once it has propagated. Left undefined = provisioning disabled.
   */
  dns01?: (challenge: Dns01Challenge) => Promise<void>;
}

export interface Dns01Challenge {
  /** FQDN of the TXT record, e.g. `_acme-challenge.devperch.com`. */
  recordName: string;
  /** TXT value the ACME server expects. */
  recordValue: string;
}

export class CertManager {
  readonly domain: string;
  private readonly certPath?: string;
  private readonly keyPath?: string;
  private readonly dns01?: (c: Dns01Challenge) => Promise<void>;
  private context?: tls.SecureContext;

  constructor(opts: CertManagerOptions) {
    this.domain = opts.domain.replace(/^\.+|\.+$/g, "").toLowerCase();
    this.certPath = opts.certPath ?? process.env.DEVPERCH_TLS_CERT;
    this.keyPath = opts.keyPath ?? process.env.DEVPERCH_TLS_KEY;
    this.dns01 = opts.dns01;
    this.load();
  }

  /** True once a usable cert/key pair has been loaded. */
  hasContext(): boolean {
    return this.context !== undefined;
  }

  /** Load (or reload) the cert/key pair from disk. Safe to call repeatedly. */
  load(): boolean {
    if (!this.certPath || !this.keyPath) return false;
    if (!fs.existsSync(this.certPath) || !fs.existsSync(this.keyPath)) return false;
    this.context = tls.createSecureContext({
      cert: fs.readFileSync(this.certPath),
      key: fs.readFileSync(this.keyPath),
    });
    return true;
  }

  /**
   * SNI callback for `tls`/`https`. One wildcard context covers every subdomain,
   * so we ignore `servername` and return the single context.
   */
  sniCallback = (
    _servername: string,
    cb: (err: Error | null, ctx?: tls.SecureContext) => void,
  ): void => {
    if (!this.context) {
      cb(new Error("devperch edge: no TLS certificate configured (see cert-manager)"));
      return;
    }
    cb(null, this.context);
  };

  /**
   * Ensure a valid wildcard cert exists, obtaining/renewing it via ACME DNS-01
   * when necessary. **Stub:** wire an ACME client (e.g. `acme-client`) here and
   * publish the challenge through {@link CertManagerOptions.dns01}. Until then,
   * supply the cert out-of-band (disk paths / the cert sidecar).
   */
  async ensureWildcard(): Promise<void> {
    if (this.load()) return; // already have a cert on disk
    if (!this.dns01) {
      throw new Error(
        "devperch edge: automatic wildcard issuance not configured. " +
          "Provide DEVPERCH_TLS_CERT/DEVPERCH_TLS_KEY, or implement the DNS-01 hook. " +
          "See docs/edge-deployment.md.",
      );
    }
    // Reference flow (implement with an ACME client):
    //   1. Create/reuse an ACME account key.
    //   2. Request an order for [`${domain}`, `*.${domain}`].
    //   3. For each DNS-01 authorization, call this.dns01({ recordName, recordValue }).
    //   4. Finalize, download the cert chain, persist to certPath/keyPath.
    //   5. this.load(); schedule renewal ~30 days before expiry.
    throw new Error("devperch edge: DNS-01 issuance stub — implement ensureWildcard().");
  }
}
