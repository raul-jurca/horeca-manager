import { describe, expect, it } from "vitest";
import { normalizePhone } from "./phone";

const ok = (data: string) => ({ ok: true, data });
const err = (error: string) => ({ ok: false, error });

describe("normalizePhone", () => {
  it("normalises Romanian national numbers (trunk 0 dropped)", () => {
    expect(normalizePhone("0721 234 567")).toEqual(ok("+40721234567"));
    expect(normalizePhone("0721234567", "RO")).toEqual(ok("+40721234567"));
    expect(normalizePhone("  0721 234 567  ", "ro")).toEqual(ok("+40721234567"));
  });

  it("accepts a national number already without the trunk 0", () => {
    expect(normalizePhone("721234567", "RO")).toEqual(ok("+40721234567"));
  });

  it("takes + numbers as given", () => {
    expect(normalizePhone("+40 721 234 567")).toEqual(ok("+40721234567"));
    expect(normalizePhone("+49 151 2345 6789")).toEqual(ok("+4915123456789"));
    expect(normalizePhone("+1 202 555 0147")).toEqual(ok("+12025550147"));
  });

  it("treats 00 as +", () => {
    expect(normalizePhone("0040 721 234 567")).toEqual(ok("+40721234567"));
  });

  it("drops a stray trunk 0 after a known country code", () => {
    expect(normalizePhone("+40 0721 234 567")).toEqual(ok("+40721234567"));
    expect(normalizePhone("+36 06 30 123 4567")).toEqual(ok("+36301234567"));
  });

  it("keeps the leading 0 of Italian numbers (it is part of the number)", () => {
    expect(normalizePhone("+39 06 1234 5678")).toEqual(ok("+390612345678"));
  });

  it("uses the default country of the tenant", () => {
    expect(normalizePhone("0151 2345 6789", "DE")).toEqual(ok("+4915123456789"));
    expect(normalizePhone("06 30 123 4567", "HU")).toEqual(ok("+36301234567"));
    expect(normalizePhone("612 345 678", "ES")).toEqual(ok("+34612345678"));
    expect(normalizePhone("07911 123456", "GB")).toEqual(ok("+447911123456"));
    expect(normalizePhone("06 12 34 56 78", "FR")).toEqual(ok("+33612345678"));
  });

  it("is idempotent on its own output", () => {
    const first = normalizePhone("0721 234 567");
    expect(first.ok && normalizePhone(first.data)).toEqual(first);
  });

  it("rejects empty, letters and punctuation other than a leading +", () => {
    expect(normalizePhone("")).toEqual(err("empty"));
    expect(normalizePhone("   ")).toEqual(err("empty"));
    expect(normalizePhone("0721-234-567")).toEqual(err("invalid_characters"));
    expect(normalizePhone("072123456a")).toEqual(err("invalid_characters"));
    expect(normalizePhone("07+21234567")).toEqual(err("invalid_characters"));
    expect(normalizePhone("+")).toEqual(err("invalid_characters"));
  });

  it("rejects too short and too long numbers", () => {
    expect(normalizePhone("0721 234")).toEqual(err("too_short"));
    expect(normalizePhone("07212345678")).toEqual(err("too_long"));
    expect(normalizePhone("+1234567")).toEqual(err("too_short"));
    expect(normalizePhone("+1234567890123456")).toEqual(err("too_long"));
  });

  it("rejects an unknown default country and a + number starting with 0", () => {
    expect(normalizePhone("0721234567", "ZZ")).toEqual(err("unknown_country"));
    expect(normalizePhone("+0721234567")).toEqual(err("invalid"));
  });
});
