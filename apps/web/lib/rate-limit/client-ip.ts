import { isIP } from "node:net";

/** The one shared bucket for a request that carries no usable client address (spec 007 AC 13). */
export const UNKNOWN_IP = "unknown";

/**
 * Expand an IPv6 address to its 8 hextets (lower case, no zero compression). Input must already pass `isIP === 6`.
 * An embedded IPv4 tail (`::ffff:1.2.3.4`) is converted to two hextets first.
 */
function hextets(address: string): number[] {
  let a = address.toLowerCase();
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a);
  if (v4) {
    const [, p, q, r, s] = v4.map(Number);
    a = a.replace(v4[0], `${((p! << 8) | q!).toString(16)}:${((r! << 8) | s!).toString(16)}`);
  }
  const [head = "", tail] = a.split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const fill = tail === undefined ? [] : Array<string>(8 - left.length - right.length).fill("0");
  return [...left, ...fill, ...right].map((h) => parseInt(h, 16));
}

/**
 * One address as a rate-limit key, or null when it is not an IP address. IPv4 is kept as is. IPv6 is cut to its /64
 * prefix, because one subscriber holds a whole /64 and could otherwise take a fresh bucket for every request; an
 * IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) is the IPv4 address.
 */
function bucketAddress(raw: string): string | null {
  const value = raw.trim();
  if (value.length === 0 || value.length > 45) return null;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return null;
  const h = hextets(value);
  if (h.length !== 8 || h.some((n) => !Number.isFinite(n))) return null;
  if (h.slice(0, 5).every((n) => n === 0) && h[5] === 0xffff) {
    return `${h[6]! >> 8}.${h[6]! & 255}.${h[7]! >> 8}.${h[7]! & 255}`;
  }
  return `${h
    .slice(0, 4)
    .map((n) => n.toString(16))
    .join(":")}::/64`;
}

/**
 * The client address of a request (spec 007 AC 13): `x-real-ip`, then the first value of `x-forwarded-for`, then the
 * shared bucket `unknown`. A header that is not an IP address is skipped, so garbage cannot pick its own bucket
 * name. This is only as trustworthy as the platform in front: it must overwrite both headers (phase 15).
 */
export function clientIp(headers: Pick<Headers, "get">): string {
  const real = headers.get("x-real-ip");
  const fromReal = real === null ? null : bucketAddress(real);
  if (fromReal) return fromReal;
  const forwarded = headers.get("x-forwarded-for");
  const fromForwarded = forwarded === null ? null : bucketAddress(forwarded.split(",")[0] ?? "");
  return fromForwarded ?? UNKNOWN_IP;
}
