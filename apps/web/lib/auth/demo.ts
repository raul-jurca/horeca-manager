import "server-only";
import type { DemoSignInInput } from "@repo/shared";

/** Public on purpose (decision D4): all demo data is fictional. Server-only; never sent to the client. */
const DEMO_PASSWORD = "Password@123!";

/** Whether a tenant is the demo restaurant (`tenants.is_demo`). Every demo behaviour reads this, never an env var. */
export function isDemoTenant(tenant: { is_demo: boolean }): boolean {
  return tenant.is_demo === true;
}

/**
 * Seeded credentials for (tenant, role). The caller must have checked `isDemoTenant` first. The demo accounts
 * are named `<role>@<slug>.demo` (supabase/migrations/20261228000000_demo_seed_sample_floor.sql).
 */
export function demoCredentials({ tenant, role }: DemoSignInInput): {
  email: string;
  password: string;
} {
  return { email: `${role}@${tenant}.demo`, password: DEMO_PASSWORD };
}

/**
 * The demo password for the `/manage` re-auth form (spec 006 Q-T), or null on every other tenant. It is the
 * password the one-click logins already use, so it is public on the demo restaurant; on any other tenant a
 * password is never produced, whatever the caller passes. Server-only.
 */
export function demoPasswordFor(tenant: { is_demo: boolean }): string | null {
  return isDemoTenant(tenant) ? DEMO_PASSWORD : null;
}

/** Thrown by `assertNotDemoAccount`. Actions map it to `{ ok: false, error: "demo_account_locked" }`. */
export class DemoAccountLockedError extends Error {
  readonly code = "demo_account_locked";
  constructor() {
    super("Demo accounts cannot change their password, email or display name");
    this.name = "DemoAccountLockedError";
  }
}

/**
 * Server guard for every action that changes an account's password, email or display name (phase 6 builds
 * them; spec 013 AC 5). Demo accounts are shared by every visitor, so they are locked. Call it first in the
 * action, with the tenant the signed-in member acts in; it throws instead of returning, so a caller that
 * forgets to read a result cannot skip it.
 */
export function assertNotDemoAccount(tenant: { is_demo: boolean }): void {
  if (isDemoTenant(tenant)) throw new DemoAccountLockedError();
}

/**
 * The same guard as an action result, for the expected-error convention: `const locked =
 * guardDemoAccount(tenant); if (locked) return locked;`.
 */
export function guardDemoAccount(tenant: {
  is_demo: boolean;
}): { ok: false; error: "demo_account_locked" } | null {
  try {
    assertNotDemoAccount(tenant);
    return null;
  } catch (e) {
    if (e instanceof DemoAccountLockedError) return { ok: false, error: e.code };
    throw e;
  }
}

/**
 * Is `email` one of the seeded demo accounts? They are `<role>@<slug>.demo` and `.demo` is a reserved
 * top-level domain that can never receive mail, so no real person has such an address. The forgot-password
 * action uses it to send nothing for demo accounts without looking anyone up (a lookup by email needs the
 * service role and would reveal who exists). The reset page still re-checks by membership
 * (`isDemoOnlyAccount`), so this is a shortcut for the mail, not the guard.
 */
export function isDemoAccountEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").pop() ?? "";
  return domain === "demo" || domain.endsWith(".demo");
}
