import { z } from "zod";
import { STATS_RANGE_MAX_DAYS, STATS_TOP_ITEMS } from "../constants";
import type { Database } from "../db.types";
import { timestampSchema } from "./common";

/**
 * Stats of the /manage dashboard (spec 006, part 006d): input and result schemas of `stats_day` and `stats_range`
 * (migration 20270111000000). The functions return `jsonb`, so the generated types say `Json`; these schemas are the
 * real contract. The tenant id comes from the route on the server, never from the client.
 *
 * All amounts are minor units of the block's own currency. Blocks of different currencies are never added.
 */

type Functions = Database["public"]["Functions"];

/** A calendar date, `YYYY-MM-DD`, that exists (the service day in the tenant's timezone). */
export const statsDateSchema = z.iso.date();

/** `stats_day(p_tenant_id, p_day)`: feature `stats_basic`. */
export const statsDayInputSchema = z.object({ day: statsDateSchema });

/** `stats_range(p_tenant_id, p_from, p_to)`: feature `stats_full`; from <= to and at most 31 days. */
export const statsRangeInputSchema = z
  .object({ from: statsDateSchema, to: statsDateSchema })
  .refine((v) => v.from <= v.to, { message: "from must not be after to", path: ["to"] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < STATS_RANGE_MAX_DAYS, {
    message: `At most ${STATS_RANGE_MAX_DAYS} days`,
    path: ["to"],
  });

const minor = z.number().int();
const count = z.number().int().nonnegative();
const currencySchema = z.string().regex(/^[A-Z]{3}$/);

/** `{ revenue_minor, tips_minor, bills, covers, avg_bill_minor, avg_per_cover_minor }`, the same in a day block, a day of a range and the totals. */
const figures = {
  revenue_minor: minor,
  tips_minor: minor,
  bills: count,
  covers: count,
  avg_bill_minor: minor,
  avg_per_cover_minor: minor,
};
export const statsFiguresSchema = z.object(figures).strict();

export const statsTopItemSchema = z
  .object({ name: z.string().min(1), quantity: z.number().int().positive() })
  .strict();
const topItems = z.array(statsTopItemSchema).max(STATS_TOP_ITEMS);

/** Revenue by the local hour a bill closed (0..23, the hour of the wall clock, not of the service day). */
export const statsHourSchema = z
  .object({
    hour: z.number().int().min(0).max(23),
    revenue_minor: minor,
    tips_minor: minor,
    bills: count,
  })
  .strict();

export const statsDayCurrencySchema = z
  .object({
    currency: currencySchema,
    ...figures,
    hours: z.array(statsHourSchema),
    top_items: topItems,
  })
  .strict();

/** `stats_day` result. `tables_*` describe the floor now, whatever the day. `currencies` is empty on a day without a closed bill. */
export const statsDayResultSchema = z
  .object({
    day: statsDateSchema,
    computed_at: timestampSchema,
    timezone: z.string().min(1),
    tables_occupied: count,
    tables_total: count,
    currencies: z.array(statsDayCurrencySchema),
  })
  .strict();

export const statsRangeDaySchema = z.object({ day: statsDateSchema, ...figures }).strict();

export const statsRangeCurrencySchema = z
  .object({
    currency: currencySchema,
    totals: statsFiguresSchema,
    /** Only the days that have a closed bill in this currency, ascending: the client fills the empty days. */
    days: z.array(statsRangeDaySchema),
    top_items: topItems,
  })
  .strict();

/** `stats_range` result. */
export const statsRangeResultSchema = z
  .object({
    from: statsDateSchema,
    to: statsDateSchema,
    computed_at: timestampSchema,
    timezone: z.string().min(1),
    currencies: z.array(statsRangeCurrencySchema),
  })
  .strict();

export type StatsDayInput = z.infer<typeof statsDayInputSchema>;
export type StatsRangeInput = z.infer<typeof statsRangeInputSchema>;
export type StatsDayResult = z.infer<typeof statsDayResultSchema>;
export type StatsRangeResult = z.infer<typeof statsRangeResultSchema>;

// Compile-time link to the generated types: the RPC argument names must stay `p_tenant_id`, `p_day`, `p_from`, `p_to`.
export type StatsDayArgs = Functions["stats_day"]["Args"];
export type StatsRangeArgs = Functions["stats_range"]["Args"];
