import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  ACTION_GROUPS,
  MANAGE_ERROR_CODES,
  PLAN_ERROR_CODES,
  activityFeedResultSchema,
  activityTimelineInputSchema,
  activityTimelineResultSchema,
  lowestPlanFor,
  staffMemberRowSchema,
  toActivityFeedArgs,
  type ActionGroup,
  type ActivityCursor,
  type ActivityRow,
  type ActivityTimelineResult,
  type PlanCode,
  type TenantMoneyFormat,
} from "@repo/shared";
import { redirectToManageUnlock, requireManagePage } from "@/lib/auth/require-manage";
import { actorText } from "@/lib/domain/activity/labels";
import {
  parseActivityQuery,
  type ActivityForm,
  type RawParams,
} from "@/lib/domain/activity/filters";
import { missingFeatures } from "@/lib/plans/require-feature";
import { createClient } from "@/lib/supabase/server";

/**
 * Loaders of `/manage/activity` (spec 006 amendment 1 AC 1, 7, 8; plan 006f F2). Reads, so no Server Actions: the page
 * navigates by `searchParams` and calls these. Each one runs `requireManagePage` (session, active owner or manager, manage
 * token; no token redirects to the unlock form, also on `MG017` from the database), then calls the definer through the
 * user's own client with the tenant of the ROUTE. Failures are values, except the two that are not the page's to show:
 *
 * - `not_in_plan` (the plan lacks `pos`, from the member's features or `PL001`; `plan` is the lowest plan that has it).
 * - `forbidden` (`42501`) and `unavailable` (anything else, or an answer of the wrong shape): the page throws to its
 *   error boundary (403 comes from the proxy and `requireManagePage` before this runs).
 * - MG015 (`activity_invalid_filter`): the loader runs again with the default filters and sets `reset`, so the page says
 *   "Those filters aren't valid". The URL is parsed first (`parseActivityQuery`), so this is the database disagreeing
 *   with the TypeScript checks, which should not happen.
 * - MG016 (`activity_order_not_found`) on a timeline is `notFound()`.
 */
export type ActivityFailure = {
  ok: false;
  error: "not_in_plan" | "forbidden" | "unavailable";
  /** `not_in_plan`: the lowest plan with the `pos` feature. */
  plan?: PlanCode;
};

export type TableOption = { id: string; label: string; archived: boolean };
export type StaffOption = {
  /** The user id the filter matches. */
  id: string;
  /** "Ana Pop", "Ana Pop (former staff)", or "Former staff". */
  label: string;
};

export type ActivityFeedData = {
  rows: ActivityRow[];
  /** The cursor of the next page; null on the last one. */
  next: ActivityCursor | null;
  /** Whether this page was asked for with a cursor (an older page, not the newest). */
  paged: boolean;
  form: ActivityForm;
  /** The URL had a filter or cursor that was refused; the defaults are shown. */
  reset: boolean;
  filtered: boolean;
  options: { tables: TableOption[]; staff: StaffOption[]; groups: readonly ActionGroup[] };
  timezone: string;
  format: TenantMoneyFormat;
  /** Whether bookings and queue rows can appear (the plan has them). */
  hasBookings: boolean;
  hasQueue: boolean;
  nowIso: string;
};

const notInPlan = (): ActivityFailure => ({
  ok: false,
  error: "not_in_plan",
  plan: lowestPlanFor("pos"),
});

function failureOf(error: { code?: string }): ActivityFailure {
  switch (error.code) {
    case PLAN_ERROR_CODES.feature_not_in_plan:
      return notInPlan();
    case MANAGE_ERROR_CODES.forbidden:
      return { ok: false, error: "forbidden" };
    default:
      return { ok: false, error: "unavailable" };
  }
}

/** The raw query as the unlock form should bring the manager back to it (path and query, tenant relative). */
function nextOf(path: string, params: RawParams): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v]) q.append(k, x);
  }
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

const byLabel = (a: { label: string }, b: { label: string }) =>
  a.label.localeCompare(b.label, "en", { numeric: true, sensitivity: "base" });

const emptyMember = {
  actor_kind: "member",
  actor_name: null,
  actor_role: null,
  actor_active: null,
  actor_user_id: null,
} as const;

/**
 * The staff filter: current members (inactive ones marked), then people who only appear in the rows on this page
 * (removed from the team, so no longer listed), then the selected id when nothing knows it. A removed member with no
 * snapshot name is "Former staff".
 */
export function staffOptions(
  members: readonly { user_id: string; display_name: string; active: boolean }[],
  rows: readonly ActivityRow[],
  selected: string,
): StaffOption[] {
  const out = new Map<string, StaffOption>();
  for (const m of members) {
    out.set(m.user_id, {
      id: m.user_id,
      label: m.active ? m.display_name : `${m.display_name} (former staff)`,
    });
  }
  for (const r of rows) {
    if (r.actor_kind !== "member" || !r.actor_user_id || out.has(r.actor_user_id)) continue;
    out.set(r.actor_user_id, {
      id: r.actor_user_id,
      label: actorText({ ...r, actor_active: false }),
    });
  }
  if (selected && !out.has(selected)) {
    out.set(selected, {
      id: selected,
      label: actorText({ ...emptyMember, actor_user_id: selected }),
    });
  }
  return [...out.values()].sort(byLabel);
}
const tableRowSchema = z.object({
  id: z.guid(),
  label: z.string(),
  archived_at: z.string().nullable(),
});

/** Tables of the restaurant for the filter, archived ones too, marked. Active first, then archived, each by label. */
export function tableOptions(rows: readonly z.infer<typeof tableRowSchema>[]): TableOption[] {
  return rows
    .map((t) => ({ id: t.id, label: t.label, archived: t.archived_at !== null }))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || byLabel(a, b));
}

/**
 * One page of the feed for the URL's filters. `params` is the page's `searchParams` as they are; they are parsed and
 * validated here, never passed on. `opts.now` is for tests.
 */
export async function loadActivityFeed(
  slug: string,
  params: RawParams,
  opts: { now?: Date } = {},
): Promise<{ ok: true; data: ActivityFeedData } | ActivityFailure> {
  const gate = await requireManagePage(slug, "menu_admin", {
    next: nextOf("/manage/activity", params),
  });
  if (missingFeatures(gate.features, "pos").length > 0) return notInPlan();

  const now = opts.now ?? new Date();
  const tz = gate.tenant.timezone;
  const supabase = await createClient();
  const unlock = () => redirectToManageUnlock(gate.tenant.slug, nextOf("/manage/activity", params));

  let query = parseActivityQuery(params, tz, now);
  let reset = query.invalid;
  const callFeed = (input: typeof query.input) =>
    supabase.rpc("manage_activity_feed", toActivityFeedArgs(gate.tenant.id, input));

  const [tables, staff, firstFeed] = await Promise.all([
    supabase.from("dining_tables").select("id,label,archived_at").eq("tenant_id", gate.tenant.id),
    supabase.rpc("manage_list_staff", { p_tenant_id: gate.tenant.id }),
    callFeed(query.input),
  ]);
  let feed = firstFeed;
  if (feed.error?.code === MANAGE_ERROR_CODES.activity_invalid_filter) {
    query = parseActivityQuery({}, tz, now);
    reset = true;
    feed = await callFeed(query.input);
  }
  const errors = [feed.error, tables.error, staff.error];
  if (errors.some((e) => e?.code === MANAGE_ERROR_CODES.reauth_required)) return unlock();
  const failed = errors.find((e) => e);
  if (failed) return failureOf(failed);

  const parsed = activityFeedResultSchema.safeParse(feed.data);
  const tableRows = z.array(tableRowSchema).safeParse(tables.data);
  const members = z.array(staffMemberRowSchema).safeParse(staff.data);
  if (!parsed.success || !tableRows.success || !members.success) {
    return { ok: false, error: "unavailable" };
  }

  return {
    ok: true,
    data: {
      rows: parsed.data.rows,
      next: parsed.data.next,
      paged: query.input.cursor !== undefined,
      form: query.form,
      reset,
      filtered: query.filtered,
      options: {
        tables: tableOptions(tableRows.data),
        staff: staffOptions(members.data, parsed.data.rows, query.form.staff),
        groups: ACTION_GROUPS,
      },
      timezone: tz,
      format: gate.tenant.format,
      hasBookings: gate.features.includes("reservations"),
      hasQueue: gate.features.includes("queue"),
      nowIso: now.toISOString(),
    },
  };
}

export type OrderTimelineData = ActivityTimelineResult & {
  timezone: string;
  format: TenantMoneyFormat;
};

/** The timeline of one order, oldest first. An id that is not a uuid, and MG016, are `notFound()`. */
export async function loadOrderTimeline(
  slug: string,
  orderId: string,
): Promise<{ ok: true; data: OrderTimelineData } | ActivityFailure> {
  const input = activityTimelineInputSchema.safeParse({ order_id: orderId });
  const next = `/manage/activity/orders/${input.success ? input.data.order_id : "x"}`;
  const gate = await requireManagePage(slug, "menu_admin", { next });
  if (!input.success) notFound();
  if (missingFeatures(gate.features, "pos").length > 0) return notInPlan();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("manage_order_timeline", {
    p_tenant_id: gate.tenant.id,
    p_order_id: input.data.order_id,
  });
  if (error) {
    if (error.code === MANAGE_ERROR_CODES.reauth_required) {
      return redirectToManageUnlock(gate.tenant.slug, next);
    }
    if (error.code === MANAGE_ERROR_CODES.activity_order_not_found) notFound();
    return failureOf(error);
  }
  const parsed = activityTimelineResultSchema.safeParse(data);
  if (!parsed.success) return { ok: false, error: "unavailable" };
  return {
    ok: true,
    data: { ...parsed.data, timezone: gate.tenant.timezone, format: gate.tenant.format },
  };
}
