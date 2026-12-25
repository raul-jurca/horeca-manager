/**
 * Where `/auth/confirm` sends the user after the one-time link was verified (spec 010 AC 9a).
 *
 * `next` comes from the email link, so it is untrusted. The templates put a relative path
 * (`/auth/reset`) or, for invites, Auth's `{{ .RedirectTo }}`, which is an absolute URL. The result is
 * always one of an allowlist of exact paths; anything else is `/`.
 *
 * - An absolute URL counts only when its origin is one of `origins` (the request's own origin and the
 *   configured site origin); it is reduced to its path.
 * - A relative value must start with a single `/`.
 * - Any `%`, backslash or control character is refused instead of decoded: no allowlisted path needs
 *   them, so there is no encoding to get wrong.
 * - No query or fragment survives: the allowlist matches the whole path.
 */
const FALLBACK = "/";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ALLOWED = [/^\/auth\/reset$/, new RegExp(`^/invite/${UUID}$`)];
// C0/C1 controls and DEL (a tab or newline inside a URL is dropped by parsers: a classic bypass).
const FORBIDDEN = /[%\\\u0000-\u001f\u007f-\u009f]/;
const MAX_LENGTH = 512;

export function confirmNext(value: unknown, origins: readonly string[]): string {
  if (typeof value !== "string" || value === "" || value.length > MAX_LENGTH) return FALLBACK;
  if (FORBIDDEN.test(value)) return FALLBACK;

  let path: string;
  if (value.startsWith("/")) {
    if (value.startsWith("//")) return FALLBACK;
    path = value;
  } else {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return FALLBACK;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return FALLBACK;
    if (url.username !== "" || url.password !== "") return FALLBACK;
    if (!origins.includes(url.origin)) return FALLBACK;
    path = `${url.pathname}${url.search}${url.hash}`;
  }
  return ALLOWED.some((re) => re.test(path)) ? path : FALLBACK;
}
