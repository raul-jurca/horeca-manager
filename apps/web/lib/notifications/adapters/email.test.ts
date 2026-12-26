import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { EMAIL_TIMEOUT_MS, RESEND_ENDPOINT, errorForStatus } from "./email-transport";
import { emailAdapter } from "./email";
import type { OutgoingMessage } from "./types";

const msg: OutgoingMessage = {
  channel: "email",
  recipient: "guest.secret@example.com",
  template: "reservation_confirmed",
  reservationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  rendered: { subject: "Subject S", text: "secret body Ana", html: "<p>secret body Ana</p>" },
};
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("EMAIL_FROM", "");
  vi.stubEnv("MAILPIT_URL", "");
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const logged = (...spies: ReturnType<typeof vi.spyOn>[]) =>
  spies.flatMap((s) => s.mock.calls.flat()).join(" ");

describe("emailAdapter without a provider", () => {
  it("holds, calls nothing, and logs neither the address nor the body", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await emailAdapter(msg)).toEqual({ outcome: "held", reason: "no_email_provider" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged(info)).not.toContain("secret");
  });

  it("is inert with a key but no sender, or a sender but no key", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubEnv("RESEND_API_KEY", "re_key");
    expect((await emailAdapter(msg)).outcome).toBe("held");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "Bistro <hi@example.com>");
    expect((await emailAdapter(msg)).outcome).toBe("held");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("emailAdapter with Resend", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "Restaurant Platform <hello@example.com>");
  });

  it("posts the message through fetch with the key and a timeout", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    expect(await emailAdapter(msg)).toEqual({ outcome: "sent" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(RESEND_ENDPOINT);
    expect(init.method).toBe("POST");
    expect(init.headers.authorization).toBe("Bearer re_test_key");
    expect(JSON.parse(init.body)).toEqual({
      from: "Restaurant Platform <hello@example.com>",
      to: ["guest.secret@example.com"],
      subject: "Subject S",
      text: "secret body Ana",
      html: "<p>secret body Ana</p>",
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(EMAIL_TIMEOUT_MS).toBe(10_000);
  });

  it.each([
    [401, "email_unauthorized"],
    [403, "email_unauthorized"],
    [422, "email_rejected"],
    [400, "email_rejected"],
    [429, "email_rate_limited"],
    [500, "email_unavailable"],
    [503, "email_unavailable"],
  ])("maps HTTP %i to the code %s, never the provider's text", async (status, code) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const text = vi.fn(async () => "provider says: guest.secret@example.com is invalid");
    const json = vi.fn(async () => ({ message: "guest.secret@example.com is invalid" }));
    fetchMock.mockResolvedValue({ ok: false, status, text, json });
    expect(await emailAdapter(msg)).toEqual({ outcome: "failed", error: code });
    expect(text).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(logged(error)).not.toContain("secret");
    expect(logged(error)).not.toContain("re_test_key");
  });

  it("fails with email_unavailable on a network error or a timeout, without the error's text", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error("connect ECONNREFUSED guest.secret@example.com"));
    expect(await emailAdapter(msg)).toEqual({ outcome: "failed", error: "email_unavailable" });
    expect(logged(error)).not.toContain("secret");
  });

  it("does not retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await emailAdapter(msg);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("prefers Resend over Mailpit when both are set", async () => {
    vi.stubEnv("MAILPIT_URL", "http://127.0.0.1:54324");
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    await emailAdapter(msg);
    expect(fetchMock.mock.calls[0]![0]).toBe(RESEND_ENDPOINT);
  });
});

describe("emailAdapter with Mailpit", () => {
  it("posts to /api/v1/send on a loopback URL", async () => {
    vi.stubEnv("MAILPIT_URL", "http://127.0.0.1:54324/");
    vi.stubEnv("EMAIL_FROM", "Restaurant Platform <hello@example.com>");
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    expect(await emailAdapter(msg)).toEqual({ outcome: "sent" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:54324/api/v1/send");
    expect(JSON.parse(init.body)).toEqual({
      From: { Email: "hello@example.com", Name: "Restaurant Platform" },
      To: [{ Email: "guest.secret@example.com" }],
      Subject: "Subject S",
      Text: "secret body Ana",
      HTML: "<p>secret body Ana</p>",
    });
  });

  it("uses a default sender without EMAIL_FROM", async () => {
    vi.stubEnv("MAILPIT_URL", "http://localhost:54324");
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    await emailAdapter(msg);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).From.Email).toBe("no-reply@localhost");
  });

  it("ignores a MAILPIT_URL that is not on localhost and holds", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("MAILPIT_URL", "https://mail.example.com");
    expect((await emailAdapter(msg)).outcome).toBe("held");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged(warn)).toContain("MAILPIT_URL ignored");
  });
});

describe("errorForStatus", () => {
  it("treats any other client error as a rejection", () => {
    expect(errorForStatus(404)).toBe("email_rejected");
  });
});
