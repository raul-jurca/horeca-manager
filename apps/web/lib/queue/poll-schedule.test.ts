import { describe, expect, it } from "vitest";
import { MAX_POLL_BACKOFF_MS, nextPollDelay } from "./poll-schedule";

describe("nextPollDelay", () => {
  it("is the interval after a success", () => {
    expect(nextPollDelay(10_000, 0)).toBe(10_000);
    expect(nextPollDelay(5_000, 0)).toBe(5_000);
  });
  it("doubles with each failure and stops at 30 s", () => {
    expect([1, 2, 3, 4].map((n) => nextPollDelay(5_000, n))).toEqual([
      10_000, 20_000, 30_000, 30_000,
    ]);
    expect([1, 2, 3].map((n) => nextPollDelay(10_000, n))).toEqual([20_000, 30_000, 30_000]);
    expect(MAX_POLL_BACKOFF_MS).toBe(30_000);
  });
  it("never goes below the interval, even for a slow one", () => {
    expect(nextPollDelay(60_000, 1)).toBe(60_000);
  });
});
