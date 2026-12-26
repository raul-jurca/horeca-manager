import "server-only";
import { parseSender, type EmailProvider } from "../email-provider";

/**
 * The HTTP side of the email adapter (spec 007 AC 18): one function per provider behind one shape, so a second
 * provider with an HTTP send API is one more function. Plain `fetch`, no package. A result carries a short code,
 * never the provider's response text (it can echo the address), and nothing here logs the address or the body.
 */
export type EmailRequest = { to: string; subject: string; text: string; html: string };
export type EmailErrorCode =
  "email_unauthorized" | "email_rejected" | "email_rate_limited" | "email_unavailable";
export type TransportResult = { ok: true } | { ok: false; error: EmailErrorCode };

export const EMAIL_TIMEOUT_MS = 10_000;
export const RESEND_ENDPOINT = "https://api.resend.com/emails";

/** An HTTP status of a provider's answer, as a code. */
export function errorForStatus(status: number): EmailErrorCode {
  if (status === 401 || status === 403) return "email_unauthorized";
  if (status === 429) return "email_rate_limited";
  if (status >= 500) return "email_unavailable";
  return "email_rejected";
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
      cache: "no-store",
      // never follow a redirect: the body holds the guest's address
      redirect: "error",
    });
    // the body is never read: it is not needed and may hold the address
    return res.ok
      ? ({ ok: true } as const)
      : ({ ok: false, error: errorForStatus(res.status) } as const);
  } catch {
    return { ok: false, error: "email_unavailable" } as const; // network error or timeout
  }
}

export async function sendThrough(
  provider: EmailProvider,
  message: EmailRequest,
): Promise<TransportResult> {
  if (provider.kind === "resend") {
    return post(
      RESEND_ENDPOINT,
      { authorization: `Bearer ${provider.apiKey}` },
      {
        from: provider.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      },
    );
  }
  const from = parseSender(provider.from);
  return post(
    `${provider.url}/api/v1/send`,
    {},
    {
      From: { Email: from.email, ...(from.name ? { Name: from.name } : {}) },
      To: [{ Email: message.to }],
      Subject: message.subject,
      Text: message.text,
      HTML: message.html,
    },
  );
}
