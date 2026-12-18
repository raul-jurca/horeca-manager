import { z } from "zod";

/** Postgres uuid. `guid` (not `uuid`) because seeded/fixed ids may not carry RFC version bits. */
export const idSchema = z.guid();

/** timestamptz as serialised by PostgREST (ISO 8601 with offset). */
export const timestampSchema = z.iso.datetime({ offset: true });

/** Mirrors `check (length(btrim(name)) between 1 and 120)`. */
export const nameSchema = z
  .string()
  .refine((v) => v.trim().length >= 1, "Name is required")
  .refine((v) => v.length <= 120, "Name must be at most 120 characters");

/** Mirrors `check (length(btrim(label)) between 1 and 40)`. */
export const labelSchema = z
  .string()
  .refine((v) => v.trim().length >= 1, "Label is required")
  .refine((v) => v.length <= 40, "Label must be at most 40 characters");

/** Postgres int4 range. */
export const INT4_MAX = 2_147_483_647;
export const sortOrderSchema = z.number().int().min(-INT4_MAX).max(INT4_MAX);
