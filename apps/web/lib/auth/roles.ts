import type { TenantRole } from "@repo/shared";

/** Where a role lands after signing in without a (valid) `next`. Tenant-relative. */
export function homePathForRole(role: TenantRole): "/pos" | "/manage" {
  return role === "owner" || role === "manager" ? "/manage" : "/pos";
}
