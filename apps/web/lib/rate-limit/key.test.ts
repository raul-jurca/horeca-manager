import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { emailKey, ipTenantKey, rateLimitKeyHash, toByteaHex } from "./key";

const SECRET = "a-test-secret-of-at-least-32-bytes-long";

describe("rateLimitKeyHash", () => {
  it("is the HMAC-SHA-256 of the value under the secret: 32 bytes", () => {
    const hash = rateLimitKeyHash(SECRET, "198.51.100.7");
    expect(hash).toHaveLength(32);
    expect(hash.equals(createHmac("sha256", SECRET).update("198.51.100.7").digest())).toBe(true);
  });

  it("differs per value and per secret, and never contains the raw value", () => {
    const a = rateLimitKeyHash(SECRET, "198.51.100.7");
    expect(a.equals(rateLimitKeyHash(SECRET, "198.51.100.8"))).toBe(false);
    expect(a.equals(rateLimitKeyHash(`${SECRET}x`, "198.51.100.7"))).toBe(false);
    expect(a.toString("hex")).not.toContain(Buffer.from("198.51.100.7").toString("hex"));
  });
});

describe("toByteaHex", () => {
  it("is the PostgREST bytea form", () => {
    expect(toByteaHex(Buffer.from([1, 2, 255]))).toBe("\\x0102ff");
    expect(toByteaHex(rateLimitKeyHash(SECRET, "k"))).toMatch(/^\\x[0-9a-f]{64}$/);
  });
});

describe("keys", () => {
  it("an email key is trimmed and lower-cased, so spelling variants share one counter", () => {
    expect(emailKey("  Ana@Example.COM ")).toBe("ana@example.com");
  });

  it("an IP and restaurant key joins them with a separator neither can contain", () => {
    expect(ipTenantKey("198.51.100.7", "bistro")).toBe("198.51.100.7|bistro");
    expect(ipTenantKey("198.51.100.7", "bistro")).not.toBe(ipTenantKey("198.51.100.7", "bistro2"));
  });
});
