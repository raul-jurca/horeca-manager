import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  GUEST_REQUEST_COOKIE_MAX_AGE_SECONDS,
  GUEST_REQUEST_COOKIE_OPTIONS,
  guestRequestCookieName,
  guestRequestCookieValue,
  parseGuestRequestCookie,
} from "./cookie";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const ID = "11111111-1111-4111-8111-111111111111";

describe("guest request cookie (spec 008 AC 11)", () => {
  it("is named gr_<kind>_<first 16 hex of sha256(token)>", () => {
    const hex = createHash("sha256").update(TOKEN).digest("hex");
    expect(guestRequestCookieName("bill", TOKEN)).toBe(`gr_bill_${hex.slice(0, 16)}`);
  });

  it("differs per kind and per code", () => {
    const a = guestRequestCookieName("call", TOKEN);
    expect(guestRequestCookieName("bill", TOKEN)).not.toBe(a);
    expect(guestRequestCookieName("call", "ZyXwVuTsRqPoNmLkJiHgFe")).not.toBe(a);
  });

  it("holds the request id and the secret and reads them back", () => {
    const secret = "f".repeat(64);
    expect(parseGuestRequestCookie(guestRequestCookieValue(ID, secret))).toEqual({
      id: ID,
      secret,
    });
  });

  it.each([undefined, "", "x", `${ID}.zz`])("reads %j as no proof", (v) => {
    expect(parseGuestRequestCookie(v)).toBeNull();
  });

  it("is httpOnly, Lax, Secure, Path=/ and lasts 2 hours", () => {
    expect(GUEST_REQUEST_COOKIE_OPTIONS).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: GUEST_REQUEST_COOKIE_MAX_AGE_SECONDS,
    });
    expect(GUEST_REQUEST_COOKIE_MAX_AGE_SECONDS).toBe(7200);
  });
});
