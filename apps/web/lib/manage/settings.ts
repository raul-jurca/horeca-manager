import "server-only";
import { z } from "zod";
import {
  manageProfileSchema,
  moneyDisplayInputSchema,
  openingHoursSchema,
  profileInputSchema,
  replaceHoursInputSchema,
  tenantMoneyFormatSchema,
  type ManageProfile,
  type OpeningHours,
  type TenantMoneyFormat,
  type TenantRole,
} from "@repo/shared";
import { requireManagePage } from "@/lib/auth/require-manage";
import { editorFromRows, type EditorWeek } from "@/lib/domain/hours/editor";
import { countryOptions, timezoneOptions } from "@/lib/domain/settings-lists";
import { createClient } from "@/lib/supabase/server";
import { first, hoursTags, nullable, runManage, tenantTags } from "./run";

/**
 * The logic of `/manage/settings` (spec 006 AC 6-8), called by the Server Actions in
 * `app/r/[tenant]/manage/settings/actions.ts` and by the page. See `run.ts` for the shared path and
 * `settings-errors.ts` for the error keys.
 */

/**
 * Profile (AC 6). `timezone` and `country` are owner-only: a manager leaves them out (or sends the stored values).
 * Cache: `tenant:<slug>`, `tenant:<id>`.
 */
export async function updateProfile(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: profileInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_update_profile", {
        p_tenant_id: ctx.tenant.id,
        p_name: a.name,
        // the definer reads null as "none"; the generated types mark the arguments non-null
        p_description: nullable(a.description),
        p_address: nullable(a.address),
        p_phone: nullable(a.phone),
        ...(a.timezone ? { p_timezone: a.timezone } : {}),
        ...(a.country ? { p_country: a.country } : {}),
      }),
    shape: (d): ManageProfile | null => {
      const row = manageProfileSchema.safeParse(first(d));
      return row.success ? row.data : null;
    },
    tags: tenantTags,
  });
}

/** Money display (AC 8): symbol, position, space, separators. The currency is not an argument. Cache: as the profile. */
export async function updateMoneyDisplay(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: moneyDisplayInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("set_tenant_money_display", {
        p_tenant_id: ctx.tenant.id,
        p_symbol: a.symbol,
        p_position: a.position,
        p_space: a.space,
        p_decimal_separator: a.decimal_separator,
        p_thousands_separator: a.thousands_separator,
      }),
    shape: (d): TenantMoneyFormat | null => {
      const row = tenantMoneyFormatSchema.safeParse(first(d));
      return row.success ? row.data : null;
    },
    tags: tenantTags,
  });
}

/**
 * Opening hours (AC 7): replaces the whole week in one call (`[]` is a week of "Closed"); overlaps are `hours_overlap`
 * with the weekday as `detail`. Answers the new rows as an editor model. Cache: `tenant:<id>:hours`.
 */
export async function replaceHours(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: replaceHoursInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_replace_hours", { p_tenant_id: ctx.tenant.id, p_rows: a.rows }),
    shape: (d): EditorWeek | null => {
      const rows = openingHoursSchema.array().safeParse(d);
      return rows.success ? editorFromRows(rows.data) : null;
    },
    tags: hoursTags,
  });
}

export type SettingsPageData = {
  tenant: { id: string; slug: string; is_demo: boolean };
  /** The caller's role: only an owner may change the timezone and the country; a manager sees them read-only. */
  viewerRole: TenantRole;
  /** True on the demo tenant: name, description, address and phone are read-only (Q-Y). */
  isDemo: boolean;
  profile: Omit<ManageProfile, "country"> & {
    /**
     * `null` until the database offers a reader for the column (no client grant exists on `tenants.country`; the
     * definer `manage_update_profile` answers it after a save). The form then shows the country as unknown and sends
     * none, which leaves it unchanged.
     */
    country: ManageProfile["country"] | null;
  };
  money: TenantMoneyFormat;
  hours: { rows: OpeningHours[]; week: EditorWeek };
  timezones: string[];
  countries: { code: string; dialCode: string }[];
};

const profileReadSchema = manageProfileSchema.omit({ country: true });

/**
 * Everything the settings page shows (AC 6-8), one call set. Page guard: redirects to the unlock page without a
 * manage token, 403 for others. Reads go through the user's client (fresh, not the cached tenant). Any failed or
 * malformed read fails the whole load (`unavailable`) so the page never shows a partial form.
 */
export async function loadSettingsPage(
  slug: string,
): Promise<{ ok: true; data: SettingsPageData } | { ok: false; error: "unavailable" }> {
  const gate = await requireManagePage(slug, "menu_admin", { next: "/manage/settings" });
  const supabase = await createClient();
  const [tenant, hours] = await Promise.all([
    supabase
      .from("tenants")
      .select(
        "id,slug,name,description,address,phone,timezone,currency,currency_symbol,symbol_position,symbol_space,decimal_separator,thousands_separator",
      )
      .eq("id", gate.tenant.id)
      .maybeSingle(),
    supabase
      .from("opening_hours")
      .select("*")
      .eq("tenant_id", gate.tenant.id)
      .order("weekday")
      .order("opens_at"),
  ]);
  if (tenant.error || hours.error || !tenant.data) return { ok: false, error: "unavailable" };
  const profile = profileReadSchema.safeParse(tenant.data);
  const money = tenantMoneyFormatSchema.safeParse(tenant.data);
  const rows = z.array(openingHoursSchema).safeParse(hours.data);
  if (!profile.success || !money.success || !rows.success)
    return { ok: false, error: "unavailable" };
  return {
    ok: true,
    data: {
      tenant: { id: gate.tenant.id, slug: gate.tenant.slug, is_demo: gate.tenant.is_demo },
      viewerRole: gate.role,
      isDemo: gate.tenant.is_demo,
      profile: { ...profile.data, country: null },
      money: money.data,
      hours: { rows: rows.data, week: editorFromRows(rows.data) },
      timezones: timezoneOptions(),
      countries: countryOptions(),
    },
  };
}
