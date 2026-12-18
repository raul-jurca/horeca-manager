const MAX_LENGTH = 512;
const MAX_DECODES = 5;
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
 * and percent-encoded variants of those (decoded until stable, at most 5 rounds; deeper nesting is rejected).
 */
export function safeNext(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_LENGTH) return null;

  // Decode until stable, checking the raw value and every intermediate/final form.
  let current = value;
  let stable = false;
  for (let i = 0; i < MAX_DECODES; i++) {
    if (!isSafeRaw(current)) return null;
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return null; // malformed escapes
    }
    if (decoded === current) {
      stable = true;
      break;
    }
    current = decoded;
  }
  if (!stable) return null; // still changing after the bound: too deeply encoded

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
