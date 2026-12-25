import {
  ACTION_GROUPS,
  activityFeedInputSchema,
  encodeActivityCursor,
  idSchema,
  type ActionGroup,
  type ActivityCursor,
  type ActivityFeedInput,
} from "@repo/shared";
import { localDayOf, localDayStart } from "../day-bounds";

/**
 * The filters of `/manage/activity`, read from the URL (spec 006 amendment 1 AC 8). Pure: no framework imports.
 *
 * The URL carries the screen's own values (`from` and `to` are calendar days in the restaurant's time zone, `to`
 * inclusive; `table` and `staff` are ids; `order` is the order number; `g` repeats once per ticked group; `cursor` is
 * the opaque keyset token). The database takes instants, so the days are turned into them here. Anything that does not
 * parse (a bad date, an unknown group, a range over 12 months, a cursor that is not ours) makes the WHOLE set invalid:
 * the page then shows the defaults and says so (MG015's message), it never guesses a half-valid filter.
 */
export const DEFAULT_RANGE_DAYS = 7;

export type ActivityForm = {
  /** `YYYY-MM-DD`, the first day (tenant time zone). */
  from: string;
  /** `YYYY-MM-DD`, the last day, inclusive. */
  to: string;
  table: string;
  order: string;
  staff: string;
  /** Ticked groups; all of them by default. */
  groups: readonly ActionGroup[];
};

export type ParsedActivityQuery = {
  /** What the form shows. On an invalid query these are the defaults. */
  form: ActivityForm;
  /** The input for the feed (instants), always valid. */
  input: ActivityFeedInput;
  /** The URL had a filter or cursor that was refused and was dropped. */
  invalid: boolean;
  /** True when the form differs from the defaults (the "Reset" link shows). */
  filtered: boolean;
};

export type RawParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined): string => {
  const x = Array.isArray(v) ? v[0] : v;
  return typeof x === "string" ? x.trim() : "";
};
const many = (v: string | string[] | undefined): string[] =>
  (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((x) => x.trim()).filter((x) => x !== "");

export function defaultActivityForm(timezone: string, now: Date): ActivityForm {
  return {
    from: localDayOf(now, timezone, -(DEFAULT_RANGE_DAYS - 1)),
    to: localDayOf(now, timezone),
    table: "",
    order: "",
    staff: "",
    groups: ACTION_GROUPS,
  };
}

/** The feed input of a form (days to instants). Null when a day is not a real date. */
export function formToInput(
  form: ActivityForm,
  timezone: string,
  cursor?: string,
): ActivityFeedInput | null {
  const from = localDayStart(form.from, timezone);
  const to = localDayStart(form.to, timezone, 1);
  if (from === null || to === null) return null;
  const order = form.order === "" ? undefined : Number(form.order);
  const raw = {
    filters: {
      from,
      to,
      ...(form.table ? { table_id: form.table } : {}),
      ...(order !== undefined ? { order_number: order } : {}),
      ...(form.staff ? { staff_id: form.staff } : {}),
      ...(form.groups.length < ACTION_GROUPS.length ? { groups: [...form.groups] } : {}),
    },
    ...(cursor ? { cursor } : {}),
  };
  const parsed = activityFeedInputSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const sameForm = (a: ActivityForm, b: ActivityForm) =>
  a.from === b.from &&
  a.to === b.to &&
  a.table === b.table &&
  a.order === b.order &&
  a.staff === b.staff &&
  a.groups.length === b.groups.length;

export function parseActivityQuery(
  params: RawParams,
  timezone: string,
  now: Date,
): ParsedActivityQuery {
  const defaults = defaultActivityForm(timezone, now);
  const fallback = (invalid: boolean): ParsedActivityQuery => ({
    form: defaults,
    // the defaults are always valid
    input: formToInput(defaults, timezone) as ActivityFeedInput,
    invalid,
    filtered: false,
  });

  const groupParams = many(params.g);
  const groups = groupParams.length === 0 ? [...ACTION_GROUPS] : [];
  for (const g of groupParams) {
    if (!(ACTION_GROUPS as readonly string[]).includes(g)) return fallback(true);
    if (!groups.includes(g as ActionGroup)) groups.push(g as ActionGroup);
  }
  const table = one(params.table);
  const staff = one(params.staff);
  const order = one(params.order);
  if (table !== "" && !idSchema.safeParse(table).success) return fallback(true);
  if (staff !== "" && !idSchema.safeParse(staff).success) return fallback(true);
  if (order !== "" && !/^[1-9]\d{0,8}$/.test(order)) return fallback(true);

  const form: ActivityForm = {
    from: one(params.from) || defaults.from,
    to: one(params.to) || defaults.to,
    table,
    order,
    staff,
    groups,
  };
  const input = formToInput(form, timezone, one(params.cursor) || undefined);
  if (input === null) return fallback(true);
  return { form, input, invalid: false, filtered: !sameForm(form, defaults) };
}

/**
 * The query string of a form (and an optional cursor), leaving out what equals the default, so a plain `/manage/activity`
 * stays plain. Used by the "Load more" link and by "Back to newest".
 */
export function activityQuery(
  form: ActivityForm,
  timezone: string,
  now: Date,
  cursor?: ActivityCursor,
): string {
  const defaults = defaultActivityForm(timezone, now);
  const q = new URLSearchParams();
  if (form.from !== defaults.from) q.set("from", form.from);
  if (form.to !== defaults.to) q.set("to", form.to);
  if (form.table) q.set("table", form.table);
  if (form.order) q.set("order", form.order);
  if (form.staff) q.set("staff", form.staff);
  if (form.groups.length < ACTION_GROUPS.length) for (const g of form.groups) q.append("g", g);
  if (cursor) q.set("cursor", encodeActivityCursor(cursor));
  const s = q.toString();
  return s ? `?${s}` : "";
}
