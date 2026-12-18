import "server-only";
import type { DemoSignInInput } from "@repo/shared";

/** Public on purpose (decision D4): all demo data is fictional. Server-only; never sent to the client. */
const DEMO_PASSWORD = "Password@123!";

/** The only tenants that have seeded demo users. */
const DEMO_TENANTS: readonly string[] = ["bistro", "barul-vechi"];

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

/** Seeded credentials for (tenant, role), or null when the tenant has no demo users. */
export function demoCredentials({
  tenant,
  role,
}: DemoSignInInput): { email: string; password: string } | null {
  if (!DEMO_TENANTS.includes(tenant)) return null;
  return { email: `${role}@${tenant}.demo`, password: DEMO_PASSWORD };
}
