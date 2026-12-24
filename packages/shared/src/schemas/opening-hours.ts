import { z } from "zod";
import type { Database } from "../db.types";
import { idSchema, timestampSchema } from "./common";

type Tables = Database["public"]["Tables"];

/** Postgres `time` as serialised by PostgREST: "HH:MM" or "HH:MM:SS". */
export const timeStringSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/, "Use a time like 18:30");

/** Minutes since midnight (0..1439) for a time string accepted by `timeStringSchema`. */
export function timeToMinutes(time: string): number {
  const [h, m] = timeStringSchema.parse(time).split(":");
  return Number(h) * 60 + Number(m);
}

/** 0 = Monday .. 6 = Sunday. */
export const weekdaySchema = z.number().int().min(0).max(6);

/**
 * One opening period. `closes_at <= opens_at` means the period ends after midnight
 * (the DB only forbids opens_at = closes_at).
 */
export const openingHoursSchema = z
  .object({
    id: idSchema,
    tenant_id: idSchema,
    weekday: weekdaySchema,
    opens_at: timeStringSchema,
    closes_at: timeStringSchema,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .refine(
    (h) =>
      !timeStringSchema.safeParse(h.opens_at).success ||
      !timeStringSchema.safeParse(h.closes_at).success ||
      timeToMinutes(h.opens_at) !== timeToMinutes(h.closes_at),
    {
      message: "Opening and closing time must differ",
      path: ["closes_at"],
    },
  ) satisfies z.ZodType<Tables["opening_hours"]["Row"]>;
export type OpeningHours = z.infer<typeof openingHoursSchema>;
