/**
 * Web Push endpoint allowlist and key validators (spec 005 AC 9, plan 005 U4). Guards against SSRF:
 * `deliver` only ever calls a push service, never an arbitrary URL. SQL keeps its own copy of the
 * host list (the subscribe definer function); the pgTAP parity test hard-codes the same list and is kept in sync by hand against `PUSH_ALLOWED_HOSTS`.
 */

/** Exact hosts, and `*.suffix` entries that match any subdomain (never the bare suffix). */
export const PUSH_ALLOWED_HOSTS = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "*.push.apple.com",
  "*.notify.windows.com",
] as const;

const HOST_LABEL = /^[a-z0-9-]+$/;

function hostAllowed(host: string): boolean {
  for (const pattern of PUSH_ALLOWED_HOSTS) {
    if (!pattern.startsWith("*.")) {
      if (host === pattern) return true;
      continue;
    }
    const suffix = pattern.slice(1); // ".push.apple.com"
    if (!host.endsWith(suffix)) continue;
    const prefix = host.slice(0, host.length - suffix.length);
    if (prefix.length > 0 && prefix.split(".").every((l) => HOST_LABEL.test(l))) return true;
  }
  return false;
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint !== endpoint.trim()) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.port !== "") return false; // the default port is normalised to ""
  // The raw authority must be the parsed host: rejects %-encoding and backslash tricks that the
  // URL parser silently normalises but a SQL copy of the check would not.
  const raw = /^https:\/\/([^/?#]*)/i.exec(endpoint)?.[1]?.replace(/:443$/, "");
  if (raw === undefined || raw.toLowerCase() !== url.hostname) return false;
  return hostAllowed(url.hostname);
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** Decodes canonical unpadded base64url; null when malformed or non-canonical. */
function decodeBase64Url(value: string): Uint8Array | null {
  if (!BASE64URL.test(value) || value.length % 4 === 1) return null;
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  let binary: string;
  try {
    binary = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const again = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return again === value ? bytes : null;
}

/** `p256dh`: a 65-byte uncompressed P-256 point (0x04 prefix), 87 base64url characters. */
export function isValidP256dh(value: string): boolean {
  if (value.length !== 87) return false;
  const bytes = decodeBase64Url(value);
  return bytes !== null && bytes.length === 65 && bytes[0] === 0x04;
}

/** `auth`: a 16-byte secret, 22 base64url characters. */
export function isValidAuth(value: string): boolean {
  if (value.length !== 22) return false;
  const bytes = decodeBase64Url(value);
  return bytes !== null && bytes.length === 16;
}
