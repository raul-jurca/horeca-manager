import "server-only";

/**
 * Which email provider is configured (spec 007 AC 18), from the environment. Server-only: the key never
 * reaches the browser.
 *
 * - `RESEND_API_KEY` and `EMAIL_FROM` both set: Resend.
 * - otherwise `MAILPIT_URL` set: the local mail catcher (local and CI only; a non-loopback host is ignored, so a
 *   stray variable can never send real guest data to another server).
 * - neither: none, and the adapter holds the row.
 */
type Env = Readonly<Record<string, string | undefined>>;

export type EmailSender = { email: string; name: string | null };
export type EmailProvider =
  { kind: "resend"; apiKey: string; from: string } | { kind: "mailpit"; url: string; from: string };

let warnedMailpit = false;
const MAILPIT_DEFAULT_FROM = "Restaurant Platform <no-reply@localhost>";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function readEmailProvider(env: Env = process.env): EmailProvider | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (apiKey && from) return { kind: "resend", apiKey, from };
  const mailpit = env.MAILPIT_URL?.trim();
  if (mailpit) {
    try {
      const url = new URL(mailpit);
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        LOOPBACK_HOSTS.has(url.hostname)
      ) {
        return { kind: "mailpit", url: url.origin, from: from || MAILPIT_DEFAULT_FROM };
      }
    } catch {
      // fall through: an unreadable URL is no provider
    }
    if (!warnedMailpit) {
      warnedMailpit = true;
      console.warn("[notifications] MAILPIT_URL ignored: it must be an http(s) URL on localhost");
    }
  }
  return null;
}

/** True when a message of a non-demo restaurant would leave through a provider. */
export function emailProviderConfigured(env: Env = process.env): boolean {
  return readEmailProvider(env) !== null;
}

/** `Name <a@b.c>` or `a@b.c` into its parts (Mailpit's send API wants them apart). */
export function parseSender(from: string): EmailSender {
  const m = /^\s*(.*?)\s*<([^<>\s]+)>\s*$/.exec(from);
  if (m) return { email: m[2]!, name: m[1] ? m[1].replace(/^"(.*)"$/, "$1") : null };
  return { email: from.trim(), name: null };
}
