import { describe, expect, it } from "vitest";
import { PUSH_ALLOWED_HOSTS, isAllowedPushEndpoint, isValidAuth, isValidP256dh } from "./push";

const b64url = (bytes: number[]) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const point = (first = 0x04, fill = 0xab) => b64url([first, ...Array(64).fill(fill)]);

describe("isAllowedPushEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://a.b.push.apple.com/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=x",
    "https://FCM.googleapis.com/x",
    "https://fcm.googleapis.com:443/x",
  ])("allows %s", (u) => expect(isAllowedPushEndpoint(u)).toBe(true));

  it.each([
    ["http scheme", "http://fcm.googleapis.com/x"],
    ["lookalike suffix", "https://fcm.googleapis.com.attacker.com/x"],
    ["lookalike prefix", "https://evilfcm.googleapis.com/x"],
    ["lookalike apple", "https://evilpush.apple.com/x"],
    ["bare apple suffix", "https://push.apple.com/x"],
    ["bare windows suffix", "https://notify.windows.com/x"],
    ["userinfo", "https://user@fcm.googleapis.com/x"],
    ["userinfo trick", "https://fcm.googleapis.com@attacker.com/x"],
    ["password", "https://u:p@fcm.googleapis.com/x"],
    ["other port", "https://fcm.googleapis.com:8443/x"],
    ["trailing dot", "https://fcm.googleapis.com./x"],
    ["ip literal", "https://127.0.0.1/x"],
    ["localhost", "https://localhost/x"],
    ["not a url", "fcm.googleapis.com/x"],
    ["empty", ""],
    ["javascript", "javascript:alert(1)"],
    ["leading space", " https://fcm.googleapis.com/x"],
    ["trailing newline", "https://fcm.googleapis.com/x\n"],
    ["embedded tab", "https://fcm.goog\tleapis.com/x"],
    ["backslash", "https://fcm.googleapis.com\\@evil.com/"],
    ["fullwidth dot", "https://fcm\u3002googleapis\u3002com/x"],
    ["encoded dot", "https://web%2Epush.apple.com/x"],
  ])("rejects %s", (_n, u) => expect(isAllowedPushEndpoint(u)).toBe(false));

  it("exports the allowlist for the SQL parity test", () => {
    expect(PUSH_ALLOWED_HOSTS).toEqual([
      "fcm.googleapis.com",
      "updates.push.services.mozilla.com",
      "*.push.apple.com",
      "*.notify.windows.com",
    ]);
  });
});

describe("isValidP256dh", () => {
  it("accepts a 65-byte uncompressed point", () => {
    const v = point();
    expect(v).toHaveLength(87);
    expect(isValidP256dh(v)).toBe(true);
  });
  it("rejects wrong prefix, length, alphabet, padding and non-canonical tails", () => {
    expect(isValidP256dh(point(0x02))).toBe(false);
    expect(isValidP256dh(point().slice(0, 86))).toBe(false);
    expect(isValidP256dh(point() + "A")).toBe(false);
    expect(isValidP256dh(point().replace(/.$/, "="))).toBe(false);
    expect(isValidP256dh(point().replace(/^./, "+"))).toBe(false);
    expect(isValidP256dh("")).toBe(false);
    // Same 87 chars but the final char sets the 2 spare bits: not the canonical encoding.
    const v = point();
    expect(isValidP256dh(v.slice(0, 86) + "B")).toBe(false);
  });
});

describe("isValidAuth", () => {
  const good = b64url(Array(16).fill(7));
  it("accepts 16 bytes", () => {
    expect(good).toHaveLength(22);
    expect(isValidAuth(good)).toBe(true);
  });
  it("rejects wrong length, alphabet and padding", () => {
    expect(isValidAuth(good.slice(0, 21))).toBe(false);
    expect(isValidAuth(good + "A")).toBe(false);
    expect(isValidAuth(good.slice(0, 21) + "=")).toBe(false);
    expect(isValidAuth(good.slice(0, 21) + "/")).toBe(false);
    expect(isValidAuth("")).toBe(false);
  });
});
