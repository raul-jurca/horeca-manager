import "server-only";
import type { z } from "zod";
import { tenantSlugSchema, type TenantRole } from "@repo/shared";
import { requireMember } from "@/lib/auth/require-member";
import { createClient } from "@/lib/supabase/server";
import { mapPosError, posError } from "./errors";
import type { PosActionResult } from "./types";

/** Roles that may write orders and lines. The host role is read-only (spec AC 2). */
export const POS_WRITE_ROLES = ["owner", "manager", "waiter"] as const satisfies TenantRole[];
/** Roles that may void a line or a payment. */
export const POS_VOID_ROLES = ["owner", "manager"] as const satisfies TenantRole[];

type Supabase = Awaited<ReturnType<typeof createClient>>;
type RpcResult = PromiseLike<{
  data: unknown;
  error: { message?: string | null; details?: string | null } | null;
}>;

/**
 * The shared shape of every POS write: Zod -> requireMember(slug, roles) -> one RPC with the
 * tenant id taken from the route -> error mapping. `requireMember` redirects or 403s (it
 * throws a framework error) when the session or role is wrong; the database checks the role
 * again. Unknown keys in `input` (for example a `tenant_id`) are dropped by the schema.
 */
export async function runPosAction<S extends z.ZodType, T>(opts: {
  slug: unknown;
  input: unknown;
  schema: S;
  roles: readonly TenantRole[];
  call: (ctx: { supabase: Supabase; tenantId: string; input: z.output<S> }) => RpcResult;
  /** Schema of the row the function returns. */
  row: z.ZodType<T>;
}): Promise<PosActionResult<T>> {
  const slug = tenantSlugSchema.safeParse(opts.slug);
  const input = opts.schema.safeParse(opts.input);
  if (!slug.success || !input.success) return { ok: false, error: posError("invalid_input") };

  const { tenant } = await requireMember(slug.data, opts.roles);
  const supabase = await createClient();
  const { data, error } = await opts.call({ supabase, tenantId: tenant.id, input: input.data });
  if (error) return { ok: false, error: mapPosError(error) };
  if (data == null) return { ok: false, error: posError("internal") };
  // The write already happened: a row that does not match its schema is reported, not thrown.
  const row = opts.row.safeParse(data);
  if (!row.success) {
    console.error("POS function returned an unexpected row", row.error.issues);
    return { ok: false, error: posError("internal") };
  }
  return { ok: true, data: row.data };
}
