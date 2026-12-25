import { z } from "zod";
import {
  DECIMAL_SEPARATORS,
  MAX_CURRENCY_SYMBOL_LENGTH,
  RESERVED_SUBDOMAINS,
  SYMBOL_POSITIONS,
  TENANT_COUNTRIES,
  THOUSANDS_SEPARATORS,
} from "../constants";
import type { Database } from "../db.types";
import { planCodeSchema } from "../plans";
import { idSchema, nameSchema, timestampSchema } from "./common";

type Tables = Database["public"]["Tables"];
type Enums = Database["public"]["Enums"];

/**
 * Mirrors the DB constraints on tenants.slug exactly:
 *  - tenants_slug_format:   ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ and 2..63 chars
 *  - tenants_slug_not_reserved
 *  - tenants_slug_no_idna:  not ^[a-z0-9]{2}--  (covers xn-- punycode)
 */
export const TENANT_SLUG_FORMAT = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const IDNA_PREFIX = /^[a-z0-9]{2}--/;

export const tenantSlugSchema = z
  .string()
  .min(2)
  .max(63)
  .regex(
    TENANT_SLUG_FORMAT,
    "Use lowercase letters, digits and hyphens; no leading or trailing hyphen",
  )
  .refine((s) => !(RESERVED_SUBDOMAINS as readonly string[]).includes(s), "This name is reserved")
  .refine((s) => !IDNA_PREFIX.test(s), "Slugs cannot have '--' in the third and fourth position");

/** `tenants.country`: the default country of phone numbers (one of the countries of `PHONE_COUNTRIES`). */
export const tenantCountrySchema = z.enum(TENANT_COUNTRIES);

/** Every IANA zone the runtime knows, plus UTC (which Intl.supportedValuesOf omits). */
const TIMEZONES = new Set<string>([...Intl.supportedValuesOf("timeZone"), "UTC"]);
export const timezoneSchema = z.string().refine((tz) => TIMEZONES.has(tz), "Unknown time zone");

export const TENANT_ROLES = [
  "owner",
  "manager",
  "waiter",
  "host",
  "kitchen",
] as const satisfies readonly Enums["tenant_role"][];
export const tenantRoleSchema = z.enum(TENANT_ROLES);
export type TenantRole = z.infer<typeof tenantRoleSchema>;
// Fails typecheck if the DB enum gains a value that TENANT_ROLES lacks.
const _rolesExhaustive: Enums["tenant_role"] extends TenantRole ? true : never = true;
void _rolesExhaustive;

/** Columns of `tenants` that clients may read (the column-level grant). */
export const tenantPublicSchema = z.object({
  id: idSchema,
  slug: tenantSlugSchema,
  name: nameSchema,
  timezone: timezoneSchema,
}) satisfies z.ZodType<Pick<Tables["tenants"]["Row"], "id" | "slug" | "name" | "timezone">>;
export type TenantPublic = z.infer<typeof tenantPublicSchema>;

/**
 * `tenantPublicSchema` plus the demo flag, the shape `getTenantBySlug` returns. `is_demo` never changes at
 * runtime (only migrations and the seed write it), so it is safe in the cross-request tenant cache.
 */
export const tenantRouteSchema = tenantPublicSchema.extend({
  is_demo: z.boolean(),
}) satisfies z.ZodType<
  Pick<Tables["tenants"]["Row"], "id" | "slug" | "name" | "timezone" | "is_demo">
>;
export type TenantRoute = z.infer<typeof tenantRouteSchema>;

/**
 * `tenantPublicSchema` plus the plan columns (spec 013), readable by anon and authenticated.
 * `plan_code` is public but, on staff routes, never read from a cached loader (spec AC 11).
 */
export const tenantWithPlanSchema = tenantPublicSchema.extend({
  is_demo: z.boolean(),
  plan_code: planCodeSchema,
}) satisfies z.ZodType<
  Pick<Tables["tenants"]["Row"], "id" | "slug" | "name" | "timezone" | "is_demo" | "plan_code">
>;
export type TenantWithPlan = z.infer<typeof tenantWithPlanSchema>;

/** Mirrors `tenants_currency_valid`: an ISO 4217 code. */
export const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);

/**
 * The money format of a tenant (spec 009a): columns readable by anon and authenticated, never writable
 * by a client. Mirrors the checks on `tenants`, including `tenants_separators_differ`. The number of
 * decimals is not stored; it comes from the currency.
 */
export const tenantMoneyFormatSchema = z
  .object({
    currency: currencyCodeSchema,
    currency_symbol: z
      .string()
      .max(MAX_CURRENCY_SYMBOL_LENGTH)
      .refine((v) => v.trim().length >= 1, "Symbol is required"),
    symbol_position: z.enum(SYMBOL_POSITIONS),
    symbol_space: z.boolean(),
    decimal_separator: z.enum(DECIMAL_SEPARATORS),
    thousands_separator: z.enum(THOUSANDS_SEPARATORS),
  })
  .refine((f) => f.decimal_separator !== f.thousands_separator, {
    message: "The separators must differ",
    path: ["thousands_separator"],
  }) satisfies z.ZodType<
  Pick<
    Tables["tenants"]["Row"],
    | "currency"
    | "currency_symbol"
    | "symbol_position"
    | "symbol_space"
    | "decimal_separator"
    | "thousands_separator"
  >
>;
export type TenantMoneyFormat = z.infer<typeof tenantMoneyFormatSchema>;

/** The format of a new tenant (the column defaults). */
export const DEFAULT_MONEY_FORMAT: TenantMoneyFormat = {
  currency: "RON",
  currency_symbol: "lei",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
};

/** Mirrors `tenants_phone_format` (length <= 40). */
export const TENANT_PHONE_FORMAT = /^\+?[0-9][0-9 ().-]{4,38}[0-9]$/;
/** Mirrors `tenants_og_image_url_format` (length <= 500). */
export const OG_IMAGE_URL_FORMAT = /^https?:\/\/\S+$/;

/** `tenantPublicSchema` plus the public profile columns added for the public page. */
export const tenantProfileSchema = tenantPublicSchema.extend({
  description: z.string().max(500).nullable(),
  address: z.string().max(200).nullable(),
  phone: z.string().max(40).regex(TENANT_PHONE_FORMAT).nullable(),
  og_image_url: z.string().max(500).regex(OG_IMAGE_URL_FORMAT).nullable(),
}) satisfies z.ZodType<
  Pick<
    Tables["tenants"]["Row"],
    "id" | "slug" | "name" | "timezone" | "description" | "address" | "phone" | "og_image_url"
  >
>;
export type TenantProfile = z.infer<typeof tenantProfileSchema>;

/** Columns an owner may update (the column-level grant). */
export const tenantUpdateSchema = z.object({
  name: nameSchema,
  timezone: timezoneSchema,
}) satisfies z.ZodType<Pick<Tables["tenants"]["Update"], "name" | "timezone">>;

/** A member's display name: trimmed length 1 to 60 (the table's check constraint). */
export const displayNameSchema = z.string().trim().min(1).max(60);

export const tenantMemberSchema = z.object({
  id: idSchema,
  tenant_id: idSchema,
  user_id: idSchema,
  role: tenantRoleSchema,
  /** Shown instead of the email; 1-60 characters, set by the database (seed or default from the email). */
  display_name: displayNameSchema,
  /** Turned off (`false`): the membership stays but grants nothing (spec 006 AC 26). */
  active: z.boolean(),
  /** "Last active", written at most every 5 minutes by `touch_member_seen`. */
  last_seen_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}) satisfies z.ZodType<Tables["tenant_members"]["Row"]>;
export type TenantMember = z.infer<typeof tenantMemberSchema>;
