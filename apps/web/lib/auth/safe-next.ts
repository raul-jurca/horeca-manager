const MAX_LENGTH = 512;
// C0/C1 controls and DEL (tab/newline are stripped by URL parsers: classic bypass).
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function isSafeRaw(value: string): boolean {
  return (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\") &&
    !value.includes("\\") &&
    !CONTROL.test(value)
  );
}

/**
 * Sanitise an untrusted post-login `next` value. Returns it unchanged when it
 * is a same-origin, tenant-relative path (single leading "/"), else null.
 * Rejects: other schemes, "//host", "/\host", backslashes, control characters,
 * and percent-encoded variants of those (decoded up to twice).
 */
export function safeNext(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_LENGTH) return null;

  let current = value;
  for (let i = 0; i < 3; i++) {
    if (!isSafeRaw(current)) return null;
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return null; // malformed escapes
    }
    if (decoded === current) break;
    current = decoded;
  }

  // Dot-segments could climb out of the tenant (/r/<slug>/../<other>).
  const pathOnly = current.split(/[?#]/)[0] ?? "";
  if (pathOnly.split("/").some((seg) => seg === "." || seg === "..")) return null;

  // Final check: it must still resolve to this origin.
  try {
    const base = "http://placeholder.invalid";
    return new URL(value, base).origin === base ? value : null;
  } catch {
    return null;
  }
}
