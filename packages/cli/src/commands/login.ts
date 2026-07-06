import { writeMachineAuth } from "../auth.js";
import { bold, cyan, dim, error, info, success, warn } from "../util/log.js";
import { openUrl } from "../util/open.js";

export interface LoginOptions {
  edge: string;
}

/** OAuth-style device authorization grant (RFC 8628) response shapes. */
interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete?: string;
  expires_in: number;
  interval: number;
}

interface DeviceTokenResponse {
  token?: string;
  handle?: string;
  key_id?: string;
  /** `authorization_pending` | `slow_down` | `expired_token` | `access_denied`. */
  error?: string;
}

/**
 * §9 / §11 — `devperch login`: authenticate this machine to the edge with a
 * device flow (RFC 8628). The edge issues a short user code; you approve it in a
 * browser; we poll for the owner token and persist it to `~/.devperch/auth.json`.
 * Claiming a slug (§6) requires this so `projectId` links to an owner identity.
 */
export async function login(opts: LoginOptions): Promise<void> {
  const edge = opts.edge;
  const base = `https://${edge}`;

  info(`authenticating this machine to ${bold(edge)}…`);

  let start: DeviceCodeResponse;
  try {
    start = await requestDeviceCode(base);
  } catch (err) {
    error(`could not reach the edge device endpoint at ${cyan(`${base}/api/device/code`)}`);
    warn(
      `${(err as Error).message}. The managed edge or your self-hosted edge (see ${bold(
        "docs/edge-deployment.md",
      )}) must be running and expose the device-flow API.`,
    );
    process.exitCode = 1;
    return;
  }

  const verifyUrl = start.verification_uri_complete ?? start.verification_uri;
  console.log("");
  console.log(`   ${dim("1.")} visit  ${cyan(start.verification_uri)}`);
  console.log(`   ${dim("2.")} enter  ${bold(start.user_code)}`);
  console.log("");
  await openUrl(verifyUrl);

  const token = await pollForToken(base, start);
  if (!token) {
    error("login timed out or was denied.");
    process.exitCode = 1;
    return;
  }

  writeMachineAuth({
    token: token.token!,
    handle: token.handle ?? "unknown",
    edge,
    keyId: token.key_id,
    loggedInAt: Date.now(),
  });
  success(`logged in as ${bold(token.handle ?? "unknown")} on ${bold(edge)}`);
  info(`saved to ${dim("~/.devperch/auth.json")}`);
}

async function requestDeviceCode(base: string): Promise<DeviceCodeResponse> {
  const res = await fetch(`${base}/api/device/code`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client: "devperch-cli" }),
  });
  if (!res.ok) throw new Error(`edge returned ${res.status}`);
  return (await res.json()) as DeviceCodeResponse;
}

/** Poll the token endpoint, honoring the RFC 8628 `interval` / `slow_down`. */
async function pollForToken(
  base: string,
  start: DeviceCodeResponse,
): Promise<DeviceTokenResponse | undefined> {
  const deadline = Date.now() + start.expires_in * 1000;
  let interval = Math.max(1, start.interval) * 1000;

  while (Date.now() < deadline) {
    await sleep(interval);
    const res = await fetch(`${base}/api/device/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ device_code: start.device_code }),
    }).catch(() => undefined);

    if (!res) continue;
    const body = (await res.json().catch(() => ({}))) as DeviceTokenResponse;

    if (body.token) return body;
    if (body.error === "slow_down") interval += 2000;
    if (body.error === "access_denied" || body.error === "expired_token") return undefined;
    // otherwise `authorization_pending` → keep polling
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
