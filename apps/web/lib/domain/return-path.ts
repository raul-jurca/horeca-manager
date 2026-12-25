/**
 * Where to send a visitor back to after a form POST. Pure: no Next.js imports.
 *
 * The path is TENANT-RELATIVE (`/pos/tables`, never `/r/bistro/pos/tables`): the redirect is built
 * from it by `tenantHref`, which adds the `/r/<slug>` prefix or not for the host form the visitor
 * used. So a return path can only ever land inside the same tenant on the same origin.
 */

const MAX_LENGTH = 512;
const CONTROL = /[\u0000-\u001f\u007f]/;

function hasUnsafeShape(value: string): boolean {
  return (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    CONTROL.test(value) ||
    value
      .split(/[?#]/)[0]!
      .split("/")
      .some((s) => s === "." || s === "..")
  );
}

/**
 * The path when it is a plain same-origin, same-tenant relative path, else null: must start with a
 * single `/`; no `//` (protocol-relative), no scheme, no backslash, no control characters, no dot
 * segments, also after one round of percent-decoding. A path that points at the locked page itself
 * is refused (it would just come back here).
 */
export function safeTenantPath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_LENGTH) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (hasUnsafeShape(raw) || hasUnsafeShape(decoded)) return null;
  // Belt and braces: it must resolve against any origin to that same origin.
  try {
    if (new URL(raw, "http://same-origin.invalid").origin !== "http://same-origin.invalid") {
      return null;
    }
  } catch {
    return null;
  }
  if (/^\/not-in-plan(?:[/?#]|$)/.test(decoded)) return null;
  return raw;
}

/**
 * Tenant-relative `path?query` of a request URL: drops the `/r/<slug>` prefix of the path form;
 * the subdomain form is already tenant-relative.
 */
export function tenantRelativePath(url: URL, slug: string): string {
  const prefix = `/r/${slug}`;
  let path = url.pathname;
  if (path === prefix || path.startsWith(`${prefix}/`)) path = path.slice(prefix.length) || "/";
  return `${path}${url.search}`;
}

/**
 * CSRF guard for a cookie-authenticated POST route handler (Server Actions get this from Next, a
 * route handler does not): the `Origin` header must be present and name the host the request was
 * sent to. A missing or `null` Origin is refused.
 */
export function isSameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}
