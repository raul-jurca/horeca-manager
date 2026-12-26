import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GUEST_DATA_ERASE_AFTER_HOURS,
  GUEST_DATA_PROMISE_HOURS,
  RATE_LIMITED_CODE,
  RATE_LIMITS,
  QUEUE_LIVE_STATUSES,
  QUEUE_STATUSES,
  RESERVATION_LOOKUP_STATUSES,
  RESERVATION_STATUSES,
  openOrderInputSchema,
  rateLimitBucketSchema,
  rateLimitTakeResultSchema,
  rateLimitedErrorSchema,
} from "./index";

const read = (name: string) =>
  readFileSync(new URL(`../../../supabase/migrations/${name}`, import.meta.url), "utf8");

describe("RATE_LIMITS (spec 007 AC 10)", () => {
  const entries = Object.entries(RATE_LIMITS);
  it("has the limits of the spec", () => {
    expect(RATE_LIMITS["signin.ip"]).toEqual({ limit: 20, windowSeconds: 900 });
    expect(RATE_LIMITS["signin.email"]).toEqual({ limit: 10, windowSeconds: 900 });
    expect(RATE_LIMITS["admin-signin.ip"]).toEqual({ limit: 10, windowSeconds: 900 });
    expect(RATE_LIMITS["admin-signin.email"]).toEqual({ limit: 5, windowSeconds: 900 });
    expect(RATE_LIMITS["manage-reauth.ip"]).toEqual({ limit: 20, windowSeconds: 900 });
    expect(RATE_LIMITS["manage-reauth.user"]).toEqual({ limit: 10, windowSeconds: 900 });
    expect(RATE_LIMITS["forgot-password.ip"]).toEqual({ limit: 5, windowSeconds: 3600 });
    expect(RATE_LIMITS["forgot-password.email"]).toEqual({ limit: 3, windowSeconds: 3600 });
    expect(RATE_LIMITS["invite-accept.ip"]).toEqual({ limit: 20, windowSeconds: 3600 });
    expect(RATE_LIMITS["demo-login.ip"]).toEqual({ limit: 30, windowSeconds: 3600 });
    expect(RATE_LIMITS["booking.ip-tenant"]).toEqual({ limit: 10, windowSeconds: 3600 });
    expect(RATE_LIMITS["booking.ip"]).toEqual({ limit: 30, windowSeconds: 3600 });
    expect(RATE_LIMITS["guest-cancel.ip"]).toEqual({ limit: 30, windowSeconds: 3600 });
    expect(RATE_LIMITS["queue-join.ip-tenant"]).toEqual({ limit: 30, windowSeconds: 3600 });
    expect(RATE_LIMITS["queue-join.ip"]).toEqual({ limit: 30, windowSeconds: 3600 });
    expect(RATE_LIMITS["queue-leave.ip"]).toEqual({ limit: 30, windowSeconds: 3600 });
    expect(RATE_LIMITS["queue-push.ip"]).toEqual({ limit: 30, windowSeconds: 3600 });
  });
  it("every rule fits what rate_limit_take accepts (limit 1..100000, window 1..86400)", () => {
    for (const [, rule] of entries) {
      expect(Number.isInteger(rule.limit)).toBe(true);
      expect(rule.limit).toBeGreaterThanOrEqual(1);
      expect(rule.limit).toBeLessThanOrEqual(100000);
      expect(Number.isInteger(rule.windowSeconds)).toBe(true);
      expect(rule.windowSeconds).toBeGreaterThanOrEqual(1);
      expect(rule.windowSeconds).toBeLessThanOrEqual(86400);
    }
    const sql = read("20270114000100_guest_erasure_functions.sql");
    expect(sql).toContain("p_limit not between 1 and 100000");
    expect(sql).toContain("p_window_seconds not between 1 and 86400");
  });
  it("every bucket name fits the 64-character column check", () => {
    for (const [bucket] of entries) expect(bucket.length).toBeLessThanOrEqual(64);
  });
  it("the bucket schema accepts exactly the table's keys", () => {
    for (const [bucket] of entries)
      expect(rateLimitBucketSchema.safeParse(bucket).success).toBe(true);
    expect(rateLimitBucketSchema.safeParse("nope").success).toBe(false);
  });
});

describe("rate limit results", () => {
  it("validates the function result and the action error", () => {
    expect(
      rateLimitTakeResultSchema.safeParse({ allowed: true, retry_after_seconds: 0 }).success,
    ).toBe(true);
    expect(
      rateLimitTakeResultSchema.safeParse({ allowed: false, retry_after_seconds: -1 }).success,
    ).toBe(false);
    expect(RATE_LIMITED_CODE).toBe("RATE_LIMITED");
    expect(
      rateLimitedErrorSchema.safeParse({ code: "RATE_LIMITED", retryAfterSeconds: 61 }).success,
    ).toBe(true);
    expect(
      rateLimitedErrorSchema.safeParse({ code: "RATE_LIMITED", retryAfterSeconds: 0 }).success,
    ).toBe(false);
    expect(rateLimitedErrorSchema.safeParse({ code: "OTHER", retryAfterSeconds: 5 }).success).toBe(
      false,
    );
  });
});

describe("guest-data erasure constants (spec 007 AC 2)", () => {
  it("23 hours erases, the promise is 24", () => {
    expect(GUEST_DATA_ERASE_AFTER_HOURS).toBe(23);
    expect(GUEST_DATA_PROMISE_HOURS).toBe(24);
    const sql = read("20270114000100_guest_erasure_functions.sql");
    expect(sql).toContain(`now() - interval '${GUEST_DATA_ERASE_AFTER_HOURS} hours'`);
  });
  it("the lookups add the state `ended` to the status lists", () => {
    expect(RESERVATION_LOOKUP_STATUSES).toEqual([...RESERVATION_STATUSES, "ended"]);
    expect(QUEUE_LIVE_STATUSES).toEqual([...QUEUE_STATUSES, "ended"]);
  });
});

describe("openOrderInputSchema", () => {
  const table_id = "10000000-0000-0000-0000-000000000001";
  it("takes an optional client key (a uuid)", () => {
    expect(openOrderInputSchema.safeParse({ table_id }).success).toBe(true);
    expect(
      openOrderInputSchema.safeParse({
        table_id,
        client_key: "6f1c5f0e-7c1e-4a0e-9a63-3f0d6c2b8a11",
      }).success,
    ).toBe(true);
    expect(openOrderInputSchema.safeParse({ table_id, client_key: "nope" }).success).toBe(false);
  });
});
