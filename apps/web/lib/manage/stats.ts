import "server-only";
import {
  MANAGE_ERROR_CODES,
  PLAN_ERROR_CODES,
  lowestPlanFor,
  statsDayInputSchema,
  statsDayResultSchema,
  statsRangeInputSchema,
  statsRangeResultSchema,
  type Feature,
  type PlanCode,
  type TenantMoneyFormat,
} from "@repo/shared";
import { redirectToManageUnlock, requireManagePage } from "@/lib/auth/require-manage";
import { serviceDayOf, localHourOf } from "@/lib/domain/stats/days";
import {
  fillDays,
  hourBuckets,
  isStatsPeriod,
  periodRange,
  shiftAnchor,
  type DayFigures,
  type HourBucket,
  type StatsPeriod,
} from "@/lib/domain/stats/ranges";
import { createClient } from "@/lib/supabase/server";
import { getOpeningHours } from "@/lib/tenant/get-opening-hours";
import { missingFeatures } from "@/lib/plans/require-feature";

/**
 * Loaders of the `/manage` dashboard (spec 006 AC 30-35). Reads, so no Server Actions: the page navigates by
 * `searchParams` (`?day=`, `?period=&anchor=`) and calls these. Each one runs `requireManagePage` (session, active owner or
 * manager, manage token; no token redirects to the unlock form, also on `MG017` from the database), then ONE definer call
 * through the user's own client (the tenant is the route's). Failures are values, never thrown:
 *
 * - `not_in_plan` (the plan lacks `feature`; `plan` is the lowest plan that has it): Menu on Today, Service on Week and
 *   Month ("On the Full plan"). Checked from the member's features before the call and from `PL001` after it.
 * - `invalid_input`: a date that is not a real date, a period that is not `week`/`month`, or a range the database refuses.
 * - `forbidden`: the database refused the role (`42501`). `unavailable`: anything else, or an answer of the wrong shape.
 *
 * "Today" is the SERVICE day in the tenant's timezone, computed in TypeScript from the current opening hours with the
 * twin of `private.service_day_local` (01:30 after a Friday evening opening is still Friday).
 * Amounts stay per currency: one block each, never added across blocks.
 */

export type StatsFailure = {
  ok: false;
  error: "not_in_plan" | "invalid_input" | "forbidden" | "unavailable";
  /** `not_in_plan`: the feature the plan lacks and the lowest plan that includes it. */
  feature?: Extract<Feature, "stats_basic" | "stats_full">;
  plan?: PlanCode;
};

export type StatsDayBlock = {
  currency: string;
  revenue_minor: number;
  tips_minor: number;
  bills: number;
  covers: number;
  avg_bill_minor: number;
  avg_per_cover_minor: number;
  /** Hour bars without gaps; the hour in progress is flagged on today's block only. */
  hours: HourBucket[];
  top_items: { name: string; quantity: number }[];
};

export type StatsDayData = {
  /** The day shown, `YYYY-MM-DD`. */
  day: string;
  /** Today's service day in the tenant's timezone. */
  today: string;
  isToday: boolean;
  /** `HH` of the wall clock now when `isToday`, else null. */
  nowHour: number | null;
  timezone: string;
  /** "Up to hh:mm": when the numbers were computed (ISO timestamp). */
  computedAt: string;
  tablesOccupied: number;
  tablesTotal: number;
  /** One block per currency; empty on a day without a closed, paid bill. */
  blocks: StatsDayBlock[];
  format: TenantMoneyFormat;
};

export type StatsRangeBlock = {
  currency: string;
  totals: DayFigures;
  /** Every day of the range, empty days as zeros. */
  days: ({ day: string } & DayFigures)[];
  top_items: { name: string; quantity: number }[];
};

export type StatsRangeData = {
  period: StatsPeriod;
  from: string;
  to: string;
  today: string;
  /** The anchor of the previous period, always set. */
  prevAnchor: string;
  /** The anchor of the next period, clamped to today; null when this period already ends today or later. */
  nextAnchor: string | null;
  timezone: string;
  computedAt: string;
  blocks: StatsRangeBlock[];
  format: TenantMoneyFormat;
};

type DbError = { code?: string; details?: string | null } | null;

function failureOf(error: NonNullable<DbError>, feature: StatsFailure["feature"]): StatsFailure {
  switch (error.code) {
    case PLAN_ERROR_CODES.feature_not_in_plan:
      return feature
        ? { ok: false, error: "not_in_plan", feature, plan: lowestPlanFor(feature) }
        : { ok: false, error: "unavailable" };
    case MANAGE_ERROR_CODES.invalid_input:
      return { ok: false, error: "invalid_input" };
    case MANAGE_ERROR_CODES.forbidden:
      return { ok: false, error: "forbidden" };
    default:
      return { ok: false, error: "unavailable" };
  }
}

const notInPlan = (feature: NonNullable<StatsFailure["feature"]>): StatsFailure => ({
  ok: false,
  error: "not_in_plan",
  feature,
  plan: lowestPlanFor(feature),
});

type Opts = { next?: string; now?: Date };

/** The service day now, or null when the opening hours could not be read. */
async function today(tenantId: string, timezone: string, now: Date): Promise<string | null> {
  try {
    return serviceDayOf(await getOpeningHours(tenantId), now, timezone);
  } catch (cause) {
    console.error(
      "stats: could not read the opening hours",
      cause instanceof Error ? cause.message : typeof cause,
    );
    return null;
  }
}

const emptyToUndefined = (v: string | null | undefined) => (v ? v : undefined);

/**
 * Today's (or `day`'s) numbers. `day` is the raw `?day=` value: empty or missing means today.
 * The page guard gets the base feature (`menu_admin`) so a plan without `stats_basic` answers `not_in_plan` instead of a 403;
 * the feature itself is `stats_basic` (Service and Full).
 */
export async function loadStatsDay(
  slug: string,
  day?: string | null,
  opts: Opts = {},
): Promise<{ ok: true; data: StatsDayData } | StatsFailure> {
  const gate = await requireManagePage(slug, "menu_admin", { next: opts.next ?? "/manage" });
  if (missingFeatures(gate.features, "stats_basic").length > 0) return notInPlan("stats_basic");

  const now = opts.now ?? new Date();
  const tz = gate.tenant.timezone;
  const todayDay = await today(gate.tenant.id, tz, now);
  if (todayDay === null) return { ok: false, error: "unavailable" };
  const input = statsDayInputSchema.safeParse({ day: emptyToUndefined(day) ?? todayDay });
  if (!input.success) return { ok: false, error: "invalid_input" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stats_day", {
    p_tenant_id: gate.tenant.id,
    p_day: input.data.day,
  });
  if (error) {
    if (error.code === MANAGE_ERROR_CODES.reauth_required) {
      return redirectToManageUnlock(gate.tenant.slug, opts.next ?? "/manage");
    }
    return failureOf(error, "stats_basic");
  }
  const parsed = statsDayResultSchema.safeParse(data);
  if (!parsed.success) return { ok: false, error: "unavailable" };

  const r = parsed.data;
  const isToday = r.day === todayDay;
  const nowHour = isToday ? localHourOf(now, tz) : null;
  return {
    ok: true,
    data: {
      day: r.day,
      today: todayDay,
      isToday,
      nowHour,
      timezone: r.timezone,
      computedAt: r.computed_at,
      tablesOccupied: r.tables_occupied,
      tablesTotal: r.tables_total,
      blocks: r.currencies.map(({ hours, ...c }) => ({ ...c, hours: hourBuckets(hours, nowHour) })),
      format: gate.tenant.format,
    },
  };
}

/**
 * The last 7 (`week`) or 30 (`month`) service days ending on `anchor` (default today), with totals and per-day figures.
 * Page guard `requireManagePage(slug)` and feature `stats_full` (Full only); on Service the answer is `not_in_plan`
 * and the page shows "On the Full plan".
 */
export async function loadStatsRange(
  slug: string,
  period: string,
  anchor?: string | null,
  opts: Opts = {},
): Promise<{ ok: true; data: StatsRangeData } | StatsFailure> {
  const gate = await requireManagePage(slug, "menu_admin", { next: opts.next ?? "/manage" });
  if (missingFeatures(gate.features, "stats_full").length > 0) return notInPlan("stats_full");
  if (!isStatsPeriod(period)) return { ok: false, error: "invalid_input" };

  const now = opts.now ?? new Date();
  const todayDay = await today(gate.tenant.id, gate.tenant.timezone, now);
  if (todayDay === null) return { ok: false, error: "unavailable" };
  const anchorDay = emptyToUndefined(anchor) ?? todayDay;
  // the anchor is validated as the `to` of a one-day range before any arithmetic on it
  if (!statsDayInputSchema.safeParse({ day: anchorDay }).success) {
    return { ok: false, error: "invalid_input" };
  }
  const range = periodRange(period, anchorDay);
  const input = statsRangeInputSchema.safeParse(range);
  if (!input.success) return { ok: false, error: "invalid_input" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stats_range", {
    p_tenant_id: gate.tenant.id,
    p_from: input.data.from,
    p_to: input.data.to,
  });
  if (error) {
    if (error.code === MANAGE_ERROR_CODES.reauth_required) {
      return redirectToManageUnlock(gate.tenant.slug, opts.next ?? "/manage");
    }
    return failureOf(error, "stats_full");
  }
  const parsed = statsRangeResultSchema.safeParse(data);
  if (!parsed.success) return { ok: false, error: "unavailable" };

  const r = parsed.data;
  const next = shiftAnchor(period, anchorDay, 1);
  return {
    ok: true,
    data: {
      period,
      from: r.from,
      to: r.to,
      today: todayDay,
      prevAnchor: shiftAnchor(period, anchorDay, -1),
      nextAnchor: anchorDay >= todayDay ? null : next > todayDay ? todayDay : next,
      timezone: r.timezone,
      computedAt: r.computed_at,
      blocks: r.currencies.map((c) => ({
        currency: c.currency,
        totals: c.totals,
        days: fillDays(r.from, r.to, c.days),
        top_items: c.top_items,
      })),
      format: gate.tenant.format,
    },
  };
}
