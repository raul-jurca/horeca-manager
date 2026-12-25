import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const w = vi.hoisted(() => {
  class WebPushError extends Error {
    constructor(
      message: string,
      readonly statusCode: number,
    ) {
      super(message);
    }
  }
  return { sendNotification: vi.fn(), WebPushError };
});
vi.mock("web-push", () => ({
  sendNotification: w.sendNotification,
  WebPushError: w.WebPushError,
}));

import { PUSH_TIMEOUT_MS, PUSH_TTL_SECONDS, pushAdapter } from "./push";

const sub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/SECRET-ENDPOINT",
  p256dh: "SECRET-P256DH",
  auth: "SECRET-AUTH",
};
const payload = {
  title: "Your table at Bistro is ready",
  body: "Table 12.",
  url: "https://s.test/r/b/queue",
};
const vapid = { subject: "mailto:ops@example.com", publicKey: "pub", privateKey: "priv" };

beforeEach(() => vi.clearAllMocks());

describe("pushAdapter", () => {
  it("sends the JSON payload with the VAPID details, a 5 s timeout and a TTL", async () => {
    w.sendNotification.mockResolvedValue({ statusCode: 201 });
    expect(await pushAdapter(sub, payload, vapid)).toEqual({ outcome: "sent" });
    const [subscription, body, options] = w.sendNotification.mock.calls[0]!;
    expect(subscription).toEqual({
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    });
    expect(JSON.parse(body)).toEqual(payload);
    expect(options).toMatchObject({
      vapidDetails: vapid,
      timeout: PUSH_TIMEOUT_MS,
      TTL: PUSH_TTL_SECONDS,
    });
    expect(PUSH_TIMEOUT_MS).toBe(5000);
  });

  it.each([404, 410])("marks a %s as gone", async (status) => {
    w.sendNotification.mockRejectedValue(
      new w.WebPushError("Received unexpected response code", status),
    );
    expect(await pushAdapter(sub, payload, vapid)).toMatchObject({ outcome: "failed", gone: true });
  });

  it.each([301, 302, 400, 401, 413, 429, 500, 503])(
    "fails without gone on %s (a redirect is never followed)",
    async (status) => {
      w.sendNotification.mockRejectedValue(new w.WebPushError("x", status));
      const res = await pushAdapter(sub, payload, vapid);
      expect(res).toEqual({ outcome: "failed", error: `push service answered ${status}` });
    },
  );

  it("fails on a socket timeout", async () => {
    w.sendNotification.mockRejectedValue(new Error("Socket timeout"));
    expect(await pushAdapter(sub, payload, vapid)).toEqual({
      outcome: "failed",
      error: "push timed out",
    });
  });

  it("fails after 5 s in total even if the push service never answers", async () => {
    vi.useFakeTimers();
    w.sendNotification.mockReturnValue(new Promise(() => {}));
    const p = pushAdapter(sub, payload, vapid);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await p).toEqual({ outcome: "failed", error: "push timed out" });
    vi.useRealTimers();
  });

  it("fails on a network error without echoing its text (it can name the host)", async () => {
    w.sendNotification.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.1:443"));
    const res = await pushAdapter(sub, payload, vapid);
    expect(res).toEqual({ outcome: "failed", error: "push request failed" });
  });

  it("surfaces a bad VAPID configuration, which names no secret", async () => {
    w.sendNotification.mockRejectedValue(new Error("Vapid subject is not a valid URL. nope"));
    const res = await pushAdapter(sub, payload, vapid);
    expect(res).toMatchObject({
      outcome: "failed",
      error: expect.stringContaining("Vapid subject"),
    });
  });

  it("never returns the endpoint or the keys", async () => {
    for (const err of [
      new w.WebPushError("endpoint SECRET-ENDPOINT", 500),
      new Error("SECRET-AUTH"),
      "SECRET-P256DH",
    ]) {
      w.sendNotification.mockRejectedValue(err);
      expect(JSON.stringify(await pushAdapter(sub, payload, vapid))).not.toContain("SECRET");
    }
  });
});
