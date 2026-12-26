import "server-only";
import { after } from "next/server";
import type { z } from "zod";
import {
  reservationWriteResultSchema,
  tenantSlugSchema,
  type Feature,
  type TenantRole,
} from "@repo/shared";
import { deliver } from "@/lib/notifications/deliver";
import { emailProviderConfigured } from "@/lib/notifications/email-provider";
import { messageWillBeHeld } from "@/lib/notifications/policy";
import { requireFeatureResult, type FeatureGate } from "@/lib/plans/require-feature";
import { createClient } from "@/lib/supabase/server";
import { mapReservationError, reservationError } from "./errors";
import type { ReservationActionResult, StaffWriteData } from "./types";

/** Owner, manager, host and waiter (every staff role but kitchen) for `/pos/reservations`. */
export const RESERVATION_STAFF_ROLES = [
  "owner",
  "manager",
  "host",
  "waiter",
] as const satisfies TenantRole[];
/** Who edits the settings. */
export const RESERVATION_SETTINGS_ROLES = ["owner", "manager"] as const satisfies TenantRole[];
/** Who erases a guest's details on request (spec 007 AC 6): owner and manager. */
export const RESERVATION_ERASE_ROLES = ["owner", "manager"] as const satisfies TenantRole[];
export const RESERVATION_FEATURE: Feature = "reservations";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type RpcResult = PromiseLike<{
  data: unknown;
  error: { message?: string | null; details?: string | null; code?: string | null } | null;
}>;

/**
 * Zod -> requireFeatureResult(slug, feature, roles) -> one RPC with the tenant id taken from the route ->
 * error mapping. `requireMember` redirects or 403s (a framework error) for a wrong session or role; the
 * database checks both again. Unknown keys in `input` (a `tenant_id`) are dropped by the schema.
 */
export async function runGuarded<S extends z.ZodType, T>(opts: {
  slug: unknown;
  input: unknown;
  schema: S;
  roles: readonly TenantRole[];
  call: (ctx: { supabase: Supabase; tenantId: string; input: z.output<S> }) => RpcResult;
  row: z.ZodType<T>;
}): Promise<ReservationActionResult<{ row: T; gate: FeatureGate; supabase: Supabase }>> {
  const slug = tenantSlugSchema.safeParse(opts.slug);
  const input = opts.schema.safeParse(opts.input);
  if (!slug.success || !input.success)
    return { ok: false, error: reservationError("invalid_input") };

  const gate = await requireFeatureResult(slug.data, RESERVATION_FEATURE, opts.roles);
  if (!gate.ok) {
    return { ok: false, error: reservationError("feature_not_in_plan", gate.denied.feature) };
  }
  const supabase = await createClient();
  const { data, error } = await opts.call({
    supabase,
    tenantId: gate.gate.tenant.id,
    input: input.data,
  });
  if (error) return { ok: false, error: mapReservationError(error) };
  if (data == null) return { ok: false, error: reservationError("internal") };
  const row = opts.row.safeParse(data);
  if (!row.success) {
    // the write already happened: report, do not throw
    console.error("Reservation function returned an unexpected row", row.error.issues);
    return { ok: false, error: reservationError("internal") };
  }
  return { ok: true, data: { row: row.data, gate: gate.gate, supabase } };
}

/**
 * A staff writer that returns `reservation_write_result`. After the commit it hands the queued outbox
 * ids to `deliver` through `after()` (no worker, no delay for the user) and tells the screen up front
 * whether the guest's message will be held, so it can say "Call the guest". The ids stay on the server.
 */
export async function runReservationWrite<S extends z.ZodType>(opts: {
  slug: unknown;
  input: unknown;
  schema: S;
  call: (ctx: { supabase: Supabase; tenantId: string; input: z.output<S> }) => RpcResult;
}): Promise<ReservationActionResult<StaffWriteData>> {
  const res = await runGuarded({
    ...opts,
    roles: RESERVATION_STAFF_ROLES,
    row: reservationWriteResultSchema,
  });
  if (!res.ok) return res;
  const { row, gate, supabase } = res.data;

  let messageNotSent: StaffWriteData["messageNotSent"] = null;
  if (row.notification_ids.length > 0) {
    const ids = row.notification_ids;
    after(() => deliver(ids));
    const { data: guest } = await supabase
      .from("reservations")
      .select("phone,notify_channel")
      .eq("tenant_id", gate.tenant.id)
      .eq("id", row.id)
      .maybeSingle();
    if (
      guest?.phone &&
      messageWillBeHeld({
        isDemo: gate.tenant.is_demo,
        channel: guest.notify_channel === "phone" ? "phone" : "email",
        emailProviderConfigured: emailProviderConfigured(),
      })
    ) {
      messageNotSent = { phone: guest.phone };
    }
  }
  return {
    ok: true,
    data: {
      id: row.id,
      status: row.status,
      table_id: row.table_id,
      starts_at: row.starts_at,
      messageNotSent,
    },
  };
}
