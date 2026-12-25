import { describe, expect, it } from "vitest";
import { isRecentOtpSession, RECOVERY_MAX_AGE_SECONDS } from "./recovery-session";

const now = 1_800_000_000;

describe("isRecentOtpSession", () => {
  it("accepts a fresh otp or recovery entry", () => {
    expect(isRecentOtpSession([{ method: "otp", timestamp: now - 10 }], now)).toBe(true);
    expect(isRecentOtpSession([{ method: "recovery", timestamp: now - 10 }], now)).toBe(true);
  });
  it("refuses a password session", () => {
    expect(isRecentOtpSession([{ method: "password", timestamp: now - 10 }], now)).toBe(false);
  });
  it("refuses an old link session", () => {
    const old = now - RECOVERY_MAX_AGE_SECONDS - 1;
    expect(isRecentOtpSession([{ method: "otp", timestamp: old }], now)).toBe(false);
  });
  it("refuses a timestamp in the future", () => {
    expect(isRecentOtpSession([{ method: "otp", timestamp: now + 3600 }], now)).toBe(false);
  });
  it.each([undefined, null, "otp", {}, [null], [{ method: "otp" }], [{ timestamp: now }]])(
    "refuses %j",
    (amr) => {
      expect(isRecentOtpSession(amr, now)).toBe(false);
    },
  );
});
