import { describe, expect, it } from "vitest";
import { isRateLimited, rateLimitedMessage, refusal } from "./result";

describe("rateLimitedMessage (spec 007 AC 11)", () => {
  it.each([
    [1, "Too many attempts. Try again in 1 minute."],
    [59, "Too many attempts. Try again in 1 minute."],
    [60, "Too many attempts. Try again in 1 minute."],
    [61, "Too many attempts. Try again in 2 minutes."],
    [900, "Too many attempts. Try again in 15 minutes."],
    [3599, "Too many attempts. Try again in 60 minutes."],
  ])("%i seconds", (seconds, text) => {
    expect(rateLimitedMessage(seconds)).toBe(text);
  });

  it("never says 0 minutes", () => {
    expect(rateLimitedMessage(0)).toBe("Too many attempts. Try again in 1 minute.");
  });
});

describe("isRateLimited", () => {
  it("recognises the refusal shape and nothing else", () => {
    expect(
      isRateLimited({ ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 5 } }),
    ).toBe(true);
    expect(isRateLimited({ ok: false, error: "unavailable" })).toBe(false);
    expect(isRateLimited({ ok: false, error: { code: "slot_taken", message: "x" } })).toBe(false);
    expect(isRateLimited({ ok: true, error: { code: "RATE_LIMITED" } })).toBe(false);
    expect(isRateLimited(null)).toBe(false);
    expect(isRateLimited("RATE_LIMITED")).toBe(false);
  });
});

describe("refusal", () => {
  it("is the limit itself, or the caller's own error when the limiter could not decide", () => {
    const limit = { code: "RATE_LIMITED", retryAfterSeconds: 5 } as const;
    expect(refusal({ ok: false, error: limit }, "fallback")).toEqual({ ok: false, error: limit });
    expect(refusal({ ok: false, error: "unavailable" }, "fallback")).toBe("fallback");
  });
});
