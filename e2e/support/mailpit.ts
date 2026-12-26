import { expect } from "@playwright/test";

/**
 * Mailpit (local and CI Supabase catch every auth email there). Its HTTP API listens on 54324; no env var.
 * Messages are found by recipient, never by time, so parallel tests that mail different users do not mix.
 */
const MAILPIT = "http://127.0.0.1:54324/api/v1";

export type MailMessage = { ID: string; Subject: string; To: { Address: string }[] };

async function json<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new Error(`Mailpit ${what}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** The text and HTML parts of a message (the list view has only the summary). */
export async function mailBody(message: MailMessage): Promise<{ Text: string; HTML: string }> {
  const res = await fetch(`${MAILPIT}/message/${message.ID}`);
  return json<{ Text: string; HTML: string }>(res, "message");
}

/** Messages sent to one address, newest first. */
export async function mailTo(address: string): Promise<MailMessage[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${address}`)}`);
  return (await json<{ messages: MailMessage[] }>(res, "search")).messages;
}

/** Delete every message to this address, so the next wait only sees the mail the test caused. */
export async function clearMailTo(address: string): Promise<void> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${address}`)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(`Mailpit delete: HTTP ${res.status}`);
}

/** Poll until a message to this address exists (throws when none arrives within `timeout` ms). */
export async function waitForMailTo(address: string, timeout = 20_000): Promise<MailMessage> {
  await expect
    .poll(async () => (await mailTo(address)).length, {
      message: `an email to ${address}`,
      timeout,
    })
    .toBeGreaterThan(0);
  return (await mailTo(address))[0]!;
}

/** Assert that nothing is mailed to this address during a short window (polls the whole window). */
export async function expectNoMailTo(address: string, windowMs = 4_000): Promise<void> {
  await expect(waitForMailTo(address, windowMs)).rejects.toThrow();
}

/**
 * The /auth/confirm link of a message, with its origin replaced by `origin`: the template uses the Auth
 * site URL (port 3000), the e2e server may listen elsewhere (3111 in CI). Only path and query are kept.
 */
export async function confirmLinkOf(message: MailMessage, origin: string): Promise<string> {
  const res = await fetch(`${MAILPIT}/message/${message.ID}`);
  const { HTML, Text } = await json<{ HTML: string; Text: string }>(res, "message");
  // The template is HTML only: read the href of the button; the plain text Mailpit derives is the fallback.
  const href = /href="([^"]*\/auth\/confirm\?[^"]*)"/.exec(HTML)?.[1]?.replaceAll("&amp;", "&");
  const plain = /https?:\/\/[^\s)<>"]+\/auth\/confirm\?[^\s)<>"]+/.exec(Text)?.[0];
  const link = href ?? plain;
  if (!link) throw new Error(`No /auth/confirm link in the email:\n${Text}`);
  const url = new URL(link);
  return `${origin}${url.pathname}${url.search}`;
}
