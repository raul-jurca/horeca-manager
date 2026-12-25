import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { updateTag } from "next/cache";
import type { z } from "zod";
import type { Database } from "@repo/shared";
import { requireManage, type ManageContext } from "@/lib/auth/require-manage";
import type { FeatureNeed } from "@/lib/plans/require-feature";
import { createClient } from "@/lib/supabase/server";
import { fieldOfIssue, mapSettingsRpcError, type SettingsActionFailure } from "./settings-errors";

export type Db = SupabaseClient<Database>;
export type Guarded = { ctx: ManageContext; supabase: Db };

/** The first row of a PostgREST answer: a function returning a composite gives an object, `setof` an array. */
export const first = (data: unknown): unknown => (Array.isArray(data) ? data[0] : data);

/** The generated types mark every argument non-null; the definers take null for "none" (create, leave unchanged). */
export const nullable = <T>(value: T | null): T => value as T;

/** The cache tags a writer drops (plan 006 U14). The route slug is the canonical one (`ctx.tenant.slug`). */
export const tenantTags = (ctx: ManageContext) => [
  `tenant:${ctx.tenant.slug}`,
  `tenant:${ctx.tenant.id}`,
];
export const hoursTags = (ctx: ManageContext) => [`tenant:${ctx.tenant.id}:hours`];
export const menuTags = (ctx: ManageContext) => [`tenant:${ctx.tenant.id}:menu`];

/**
 * Settings and menu (`menu_admin`, the settings error mapping) or another area: then BOTH `feature` and `errors` are
 * required, so an area with its own errors can never run behind the weaker default feature gate.
 */
export type ManageArea<F extends { ok: false; error: string }> =
  | { feature?: undefined; errors?: undefined }
  | {
      /** The plan feature the guard needs. */
      feature: FeatureNeed;
      /** The area's error mapping and field names. */
      errors: {
        map: (e: { code?: string; details?: string | null }) => F;
        field: (issue: { path: PropertyKey[] } | undefined) => string | undefined;
      };
    };

/**
 * The one path of every `/manage` settings and menu write (spec 006 AC 6-13): `requireManage` first (session, active
 * owner or manager, `menu_admin`, manage token; the proxy does not protect Server Actions), then the Zod parse of
 * the input, then one definer call through the user's own client (RLS and `auth.uid()` apply; the tenant id is the
 * one the ROUTE slug resolved to, never the client's), then `updateTag` for the tags of that writer as soon as the call succeeded (the write is committed even when the
 * answer is malformed).
 */
export async function runManage<
  S extends z.ZodType,
  T,
  F extends { ok: false; error: string } = SettingsActionFailure,
>(
  opts: {
    slug: string;
    schema: S;
    input: unknown;
    call: (g: Guarded, args: z.infer<S>) => PromiseLike<{ data: unknown; error: unknown }>;
    shape: (data: unknown) => T | null;
    tags: (ctx: ManageContext) => string[];
  } & ManageArea<F>,
): Promise<{ ok: true; data: T } | F | SettingsActionFailure> {
  const g = await requireManage(opts.slug, opts.feature ?? "menu_admin");
  if (!g.ok) return g;
  const parsed = opts.schema.safeParse(opts.input);
  if (!parsed.success) {
    // name the field of the first issue so the form can highlight it, as for a database refusal
    const detail = (opts.errors?.field ?? fieldOfIssue)(parsed.error.issues[0]);
    return { ok: false, error: "invalid_input", ...(detail ? { detail } : {}) };
  }
  const guarded: Guarded = { ctx: g.data, supabase: await createClient() };
  const { data, error } = await opts.call(guarded, parsed.data);
  if (error) {
    const e = error as { code?: string; details?: string | null };
    return opts.errors ? opts.errors.map(e) : mapSettingsRpcError(e);
  }
  // The write has committed: the caches go stale whatever the shape of the answer, so drop the tags first.
  for (const tag of opts.tags(g.data)) updateTag(tag);
  const out = opts.shape(data);
  if (out === null) return { ok: false, error: "unavailable" };
  return { ok: true, data: out };
}
