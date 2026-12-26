import { describe, expect, it } from "vitest";
import { clientIp, UNKNOWN_IP } from "./client-ip";

const h = (o: Record<string, string>) => new Headers(o);

describe("clientIp (spec 007 AC 13)", () => {
  it("prefers x-real-ip over x-forwarded-for", () => {
    expect(clientIp(h({ "x-real-ip": "198.51.100.7", "x-forwarded-for": "203.0.113.9" }))).toBe(
      "198.51.100.7",
    );
  });

  it("falls back to the FIRST x-forwarded-for value", () => {
    expect(clientIp(h({ "x-forwarded-for": "203.0.113.9, 10.0.0.1, 10.0.0.2" }))).toBe(
      "203.0.113.9",
    );
    expect(clientIp(h({ "x-forwarded-for": "  203.0.113.9  " }))).toBe("203.0.113.9");
  });

  it("falls back to the shared bucket `unknown` with no header", () => {
    expect(clientIp(h({}))).toBe(UNKNOWN_IP);
    expect(UNKNOWN_IP).toBe("unknown");
  });

  it("skips a header that is not an IP address, so garbage cannot name its own bucket", () => {
    expect(clientIp(h({ "x-real-ip": "not-an-ip", "x-forwarded-for": "203.0.113.9" }))).toBe(
      "203.0.113.9",
    );
    expect(clientIp(h({ "x-real-ip": "<script>", "x-forwarded-for": "also bad" }))).toBe(
      UNKNOWN_IP,
    );
    expect(clientIp(h({ "x-real-ip": "999.1.1.1" }))).toBe(UNKNOWN_IP);
    expect(clientIp(h({ "x-real-ip": "1.2.3.4:8080" }))).toBe(UNKNOWN_IP);
    expect(clientIp(h({ "x-real-ip": "" }))).toBe(UNKNOWN_IP);
    expect(clientIp(h({ "x-real-ip": "1".repeat(100) }))).toBe(UNKNOWN_IP);
  });

  it("keeps only the first x-forwarded-for value even when a later one is valid", () => {
    expect(clientIp(h({ "x-forwarded-for": "garbage, 203.0.113.9" }))).toBe(UNKNOWN_IP);
  });

  it("buckets an IPv6 client by its /64, so one subscriber cannot take a fresh bucket per request", () => {
    const a = clientIp(h({ "x-real-ip": "2001:db8:1:2:aaaa:bbbb:cccc:dddd" }));
    const b = clientIp(h({ "x-real-ip": "2001:DB8:1:2::1" }));
    const other = clientIp(h({ "x-real-ip": "2001:db8:1:3::1" }));
    expect(a).toBe("2001:db8:1:2::/64");
    expect(b).toBe(a);
    expect(other).not.toBe(a);
  });

  it("expands zero compression before cutting the prefix", () => {
    expect(clientIp(h({ "x-real-ip": "::1" }))).toBe("0:0:0:0::/64");
    expect(clientIp(h({ "x-real-ip": "2001:db8::" }))).toBe("2001:db8:0:0::/64");
    expect(clientIp(h({ "x-real-ip": "fe80::1:2" }))).toBe("fe80:0:0:0::/64");
  });

  it("treats an IPv4-mapped IPv6 address as the IPv4 address", () => {
    expect(clientIp(h({ "x-real-ip": "::ffff:203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIp(h({ "x-real-ip": "::ffff:cb00:7109" }))).toBe("203.0.113.9");
  });
});
