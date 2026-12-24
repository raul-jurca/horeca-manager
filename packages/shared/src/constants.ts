import { z } from "zod";

/** Subdomains that can never be a tenant slug. */
export const RESERVED_SUBDOMAINS = ["www", "dashboard", "api", "admin", "app"] as const;

export const reservedSubdomainSchema = z.enum(RESERVED_SUBDOMAINS);

/**
 * EU allergen codes (the 14 declarable allergens), in display order.
 * Must match `menu_items_allergens_valid` in supabase/migrations/20261220000000_public_menu.sql.
 */
export const ALLERGENS = [
  { code: "gluten", label: "Gluten" },
  { code: "crustaceans", label: "Crustaceans" },
  { code: "eggs", label: "Eggs" },
  { code: "fish", label: "Fish" },
  { code: "peanuts", label: "Peanuts" },
  { code: "soybeans", label: "Soybeans" },
  { code: "milk", label: "Milk" },
  { code: "nuts", label: "Tree nuts" },
  { code: "celery", label: "Celery" },
  { code: "mustard", label: "Mustard" },
  { code: "sesame", label: "Sesame" },
  { code: "sulphites", label: "Sulphites" },
  { code: "lupin", label: "Lupin" },
  { code: "molluscs", label: "Molluscs" },
] as const;
export type AllergenCode = (typeof ALLERGENS)[number]["code"];

/** Dietary labels, in display order. Must match `menu_items_dietary_valid`. */
export const DIETARY = [
  { code: "vegetarian", label: "Vegetarian" },
  { code: "vegan", label: "Vegan" },
  { code: "spicy", label: "Spicy" },
] as const;
export type DietaryCode = (typeof DIETARY)[number]["code"];

/**
 * POS constants (spec 003). Each list must match the SQL check constraint it mirrors in
 * supabase/migrations/20261224000000_pos.sql; `pos.test.ts` reads the migration to prove it.
 */

/** Where a category's lines are prepared. `menu_categories_station_valid`, `order_lines.station`. */
export const STATIONS = ["kitchen", "bar"] as const;
export type Station = (typeof STATIONS)[number];

/** `order_lines.status`, in lifecycle order (`voided` is the exit from sent, preparing and ready). */
export const LINE_STATUSES = ["draft", "sent", "preparing", "ready", "served", "voided"] as const;
export type LineStatus = (typeof LINE_STATUSES)[number];

/** `orders.status`. */
export const ORDER_STATUSES = ["open", "closed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** `payments.method`. */
export const PAYMENT_METHODS = ["cash", "card", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Statuses a station display or a waiter can move a line to (`pos_set_line_status`). */
export const LINE_TARGET_STATUSES = ["preparing", "ready", "served"] as const;
/** Statuses a whole ticket can be moved to (`pos_set_ticket_status`). */
export const TICKET_TARGET_STATUSES = ["preparing", "ready"] as const;

/**
 * Errors raised by the POS database functions: `message` is the code, `code` the SQLSTATE
 * (PostgREST returns both). `detail` carries a machine-readable reason where noted in the
 * migration header (cannot_close: comma list of drafts, unserved_lines, balance; overpayment:
 * `remaining_minor=<n>`; order_not_open: the order status). Must match `private.pos_raise`.
 */
export const POS_ERROR_CODES = {
  forbidden: "42501",
  invalid_input: "22023",
  stale_version: "POS01",
  invalid_transition: "POS02",
  void_payment_first: "POS03",
  overpayment: "POS04",
  cannot_close: "POS05",
  cannot_cancel: "POS06",
  idempotency_conflict: "POS07",
  unavailable_item: "POS08",
  order_not_open: "POS09",
  not_found: "POS10",
} as const;
export type PosErrorCode = keyof typeof POS_ERROR_CODES;

/** Largest quantity of one line and largest guest count. Mirror the SQL checks. */
export const MAX_LINE_QUANTITY = 99;
export const MAX_GUEST_COUNT = 99;
export const MAX_NOTE_LENGTH = 140;
export const MAX_VOID_REASON_LENGTH = 200;
