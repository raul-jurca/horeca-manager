import { describe, expect, it } from "vitest";
import { RATE_LIMITS } from "../constants";
import {
  guestRequestCancelInputSchema,
  guestRequestCookieValueSchema,
  guestRequestCreateInputSchema,
  guestRequestStatusRowSchema,
  tableCodeTokenSchema,
} from "./guest-request";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const ID = "11111111-1111-4111-8111-111111111111";

describe("tableCodeTokenSchema (spec 008 AC 1)", () => {
  it("accepts 22 base64url characters", () => {
    expect(tableCodeTokenSchema.safeParse(TOKEN).success).toBe(true);
    expect(tableCodeTokenSchema.safeParse("a_b-c_d-e_f-g_h-i_j-kl").success).toBe(true);
  });
  it.each([
    "",
    "short",
    `${TOKEN}x`,
    `${TOKEN.slice(1)}=`,
    `${TOKEN.slice(1)}+`,
    `${TOKEN.slice(1)}/`,
    " ".repeat(22),
  ])("refuses %j", (bad) => {
    expect(tableCodeTokenSchema.safeParse(bad).success).toBe(false);
  });
});

describe("guestRequestCreateInputSchema", () => {
  it("takes a call, a bill and extras", () => {
    expect(guestRequestCreateInputSchema.safeParse({ token: TOKEN, kind: "call" }).success).toBe(
      true,
    );
    expect(
      guestRequestCreateInputSchema.safeParse({
        token: TOKEN,
        kind: "bill",
        payment: "card",
        separate: false,
      }).success,
    ).toBe(true);
    expect(
      guestRequestCreateInputSchema.safeParse({
        token: TOKEN,
        kind: "extras",
        extras: ["water", "high_chair"],
      }).success,
    ).toBe(true);
  });

  it.each([
    ["a bill without a payment", { token: TOKEN, kind: "bill", separate: false }],
    [
      "a bill with an unknown payment",
      { token: TOKEN, kind: "bill", payment: "crypto", separate: false },
    ],
    ["extras with none chosen", { token: TOKEN, kind: "extras", extras: [] }],
    ["extras with free text", { token: TOKEN, kind: "extras", extras: ["a bottle of wine"] }],
    ["a repeated extra", { token: TOKEN, kind: "extras", extras: ["water", "water"] }],
    ["a call with a tenant id", { token: TOKEN, kind: "call", tenant_id: ID }],
    ["a call with free text", { token: TOKEN, kind: "call", note: "hurry" }],
    ["an unknown kind", { token: TOKEN, kind: "dance" }],
    ["a bad token", { token: "nope", kind: "call" }],
  ])("refuses %s", (_label, input) => {
    expect(guestRequestCreateInputSchema.safeParse(input).success).toBe(false);
  });
});

describe("guestRequestCancelInputSchema", () => {
  it("is the code and the kind only; the secret never comes from the browser", () => {
    expect(guestRequestCancelInputSchema.safeParse({ token: TOKEN, kind: "bill" }).success).toBe(
      true,
    );
    expect(
      guestRequestCancelInputSchema.safeParse({ token: TOKEN, kind: "bill", secret: "x" }).success,
    ).toBe(false);
  });
});

describe("guestRequestCookieValueSchema (AC 11)", () => {
  const secret = "a".repeat(64);
  it("splits the request id and the secret", () => {
    expect(guestRequestCookieValueSchema.parse(`${ID}.${secret}`)).toEqual({ id: ID, secret });
  });
  it.each([
    "",
    ID,
    `${ID}.short`,
    `${ID}.${"A".repeat(64)}`,
    `x.${secret}`,
    `${ID}.${secret}.${secret}`,
  ])("refuses %j", (bad) => {
    expect(guestRequestCookieValueSchema.safeParse(bad).success).toBe(false);
  });
});

describe("guestRequestStatusRowSchema", () => {
  it("parses what guest_request_status returns", () => {
    const row = {
      table_label: "S2",
      restaurant_name: "Bistro",
      feature_enabled: true,
      accepting: true,
      requests: [
        {
          id: ID,
          kind: "bill",
          status: "taken",
          extras: [],
          payment: "cash",
          separate: true,
          created_at: "2027-01-16T18:00:00.000+00:00",
          done_at: null,
        },
      ],
    };
    expect(guestRequestStatusRowSchema.safeParse(row).success).toBe(true);
  });
});

describe("guest request rate limits (spec 008 AC 14)", () => {
  it("are 30 and 60 create attempts and 30 cancels per hour", () => {
    expect(RATE_LIMITS["guest-request.ip-tenant"]).toEqual({ limit: 30, windowSeconds: 3600 });
    expect(RATE_LIMITS["guest-request.ip"]).toEqual({ limit: 60, windowSeconds: 3600 });
    expect(RATE_LIMITS["guest-request-cancel.ip"]).toEqual({ limit: 30, windowSeconds: 3600 });
  });
});
