import { RESERVED_SUBDOMAINS } from "@repo/shared";

export function isReservedSubdomain(name: string): boolean {
  return (RESERVED_SUBDOMAINS as readonly string[]).includes(name);
}
