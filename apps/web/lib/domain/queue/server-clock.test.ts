import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerClock } from "./server-clock";

const SERVER = "2026-12-25T18:00:00.000Z";

describe("createServerClock", () => {
  afterEach(() => vi.useRealTimers());

  it("adds elapsed monotonic time to the server time", () => {
    let perf = 5_000;
    const clock = createServerClock(SERVER, () => perf);
    expect(clock.now().toISOString()).toBe(SERVER);
    perf += 12_500;
    expect(clock.now().toISOString()).toBe("2026-12-25T18:00:12.500Z");
    expect(clock.nowMs()).toBe(Date.parse(SERVER) + 12_500);
  });

  it("ignores a wrong device clock", () => {
    let perf = 100;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("1999-01-01T00:00:00Z"));
    const clock = createServerClock(SERVER, () => perf);
    vi.setSystemTime(new Date("2040-06-06T06:06:06Z"));
    perf += 3_000;
    expect(clock.now().toISOString()).toBe("2026-12-25T18:00:03.000Z");
  });

  it("never goes backwards if the monotonic clock misbehaves", () => {
    let perf = 1_000;
    const clock = createServerClock(SERVER, () => perf);
    perf = 500;
    expect(clock.now().toISOString()).toBe(SERVER);
  });

  it("defaults to performance.now()", () => {
    const clock = createServerClock(SERVER);
    expect(Math.abs(clock.nowMs() - Date.parse(SERVER))).toBeLessThan(1_000);
  });

  it("throws on an invalid server time", () => {
    expect(() => createServerClock("garbage")).toThrow(RangeError);
  });
});
