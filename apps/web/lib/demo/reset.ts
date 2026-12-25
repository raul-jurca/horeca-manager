import "server-only";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * The demo reset entry point (spec 013 AC 6 and AC 23, plan L4 and L5). It is a function for a job to call,
 * not a route: phase 10 schedules it nightly, and it is run once by hand after a deploy. Nothing in `app/`
 * may expose it to a client, and it takes no input: the tenant is always the demo tenant (`is_demo`).
 *
 * "Create or reset", idempotent. Through `public.demo_create_or_reset()` (service role only) it:
 *   1. creates the demo restaurant (tenant, staff accounts, rooms, menu) when the database has none, which is
 *      how it reaches a production database, because `db push` runs no seed;
 *   2. resets it with `private.reset_demo_tenant`: orders, payments, plan (Full), order counter, the whole restaurant (menu,
 *      tables, rooms, map, hours, profile) as seeded, money format, display names and the demo passwords, then
 *      the sample floor.
 * The database refuses any tenant that is not a demo tenant.
 *
 * Caches: the landing page ("demo-tenant" tag) and the tenant loader ("tenant:<slug>") cache for a few minutes,
 * so after the very first run the entry appears within that time; the phase 10 job may also call revalidateTag.
 *
 * Without this module the same thing runs from the Supabase SQL editor: `select private.ensure_demo_tenant();`.
 */
export type DemoResetResult =
  | { ok: true; data: { tenantId: string } }
  | { ok: false; error: "not_configured" | "reset_failed"; message: string };

type RpcClient = {
  rpc: (fn: "demo_create_or_reset") => PromiseLike<{
    data: unknown;
    error: { message: string } | null;
  }>;
};

// TODO(plan 013 L5): `private.reset_demo_tenant` restores the demo passwords with an `update auth.users` run
// as the function owner. Verify on the hosted project at deploy (phase 10) that `postgres` may do that. If it
// cannot, the failure shows up here as `reset_failed`, and the fix is to restore the passwords in this module
// with the service role instead: for each demo account of the tenant (ids 11111111-0000-0000-0000-0000000000xx,
// see the pattern in reset_demo_tenant), call `client.auth.admin.updateUserById(id, { password_hash })` with
// the stored bcrypt hash from `private.demo_password_hashes`, NEVER the plain password. GoTrue re-hashes a
// plain `password` with a new salt, so the result would not equal the stored hash and the guard trigger on
// `auth.users` (`private.guard_demo_password`, spec 010 N2) would refuse it; the stored hash is what the
// trigger allows. Then drop the `update auth.users` statement from the SQL function. That is the only
// service-role use besides this call.
export async function createOrResetDemoTenant(client?: RpcClient): Promise<DemoResetResult> {
  let rpcClient: RpcClient;
  try {
    rpcClient = client ?? createServiceClient();
  } catch (e) {
    return {
      ok: false,
      error: "not_configured",
      message: e instanceof Error ? e.message : "not configured",
    };
  }
  const { data, error } = await rpcClient.rpc("demo_create_or_reset");
  if (error) return { ok: false, error: "reset_failed", message: error.message };
  if (typeof data !== "string") {
    return {
      ok: false,
      error: "reset_failed",
      message: "demo_create_or_reset returned no tenant id",
    };
  }
  return { ok: true, data: { tenantId: data } };
}
