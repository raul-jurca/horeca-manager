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

/** `payments.kind` (`payments_kind_valid`): pay the rest, selected items, or one part of an equal split. */
export const PAYMENT_KINDS = ["amount", "items", "equal_part"] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

/** Statuses a station display or a waiter can move a line to (`pos_set_line_status`). */
export const LINE_TARGET_STATUSES = ["preparing", "ready", "served"] as const;
/** Statuses a whole ticket can be moved to (`pos_set_ticket_status`). */
export const TICKET_TARGET_STATUSES = ["preparing", "ready"] as const;

/**
 * Errors raised by the POS database functions: `message` is the code, `code` the SQLSTATE
 * (PostgREST returns both). `detail` carries a machine-readable reason where noted in the
 * migration header (cannot_close: comma list of drafts, unserved_lines, balance; overpayment:
 * `remaining_minor=<n>`; order_not_open: the order status; invalid_split and invalid_amount:
 * `remaining_minor=<n>`; part_amount_changed: `amount_minor=<n>`, the part's current amount).
 * Must match `private.pos_raise` as last redefined in 20270114000200_pos_open_order_key.sql.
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
  already_paid: "POS11",
  part_already_paid: "POS12",
  split_active: "POS13",
  invalid_split: "POS14",
  invalid_amount: "POS15",
  part_amount_changed: "POS16",
  /**
   * Spec 007: `pos_open_order` with a client key found another open order on the table; `detail` is that order's id.
   * The offline queue never joins it silently (spec 007 AC 34, 35).
   */
  table_opened_elsewhere: "POS17",
} as const;
export type PosErrorCode = keyof typeof POS_ERROR_CODES;

/** Largest quantity of one line and largest guest count. Mirror the SQL checks. */
export const MAX_LINE_QUANTITY = 99;
export const MAX_GUEST_COUNT = 99;
export const MAX_NOTE_LENGTH = 140;
export const MAX_VOID_REASON_LENGTH = 200;

/** `check (tip_minor between 0 and 1000000)` on payments (a sanity cap). */
export const MAX_TIP_MINOR = 1_000_000;
/** Equal split: `orders_split_parts_valid` (2 to 20 parts) and `payments_split_part_valid` (1 to 20). */
export const MIN_SPLIT_PARTS = 2;
export const MAX_SPLIT_PARTS = 20;
/** `pos_record_payment` accepts at most this many lines in one item payment. */
export const MAX_PAYMENT_LINES = 100;

/**
 * Money format of a tenant (spec 009a). Each list mirrors a check on `tenants` in
 * 20261227000000_split_payments_money_format.sql. The thousands separator may also be none ("").
 */
export const SYMBOL_POSITIONS = ["prefix", "suffix"] as const;
export type SymbolPosition = (typeof SYMBOL_POSITIONS)[number];
export const DECIMAL_SEPARATORS = [",", "."] as const;
export type DecimalSeparator = (typeof DECIMAL_SEPARATORS)[number];
/** A dot, a comma, a non-breaking space (U+00A0) or none. */
export const THOUSANDS_SEPARATORS = [".", ",", "\u00a0", ""] as const;
export type ThousandsSeparator = (typeof THOUSANDS_SEPARATORS)[number];
export const MAX_CURRENCY_SYMBOL_LENGTH = 8;

/** Spec 006 AC 10: the largest price, 1.000.000,00, in minor units (`menu_items_price_max`). */
export const MAX_PRICE_MINOR = 100_000_000;
/** `manage_replace_hours` refuses a week with more rows than this. */
export const HOURS_MAX_ROWS = 70;

/**
 * Errors raised by the platform admin functions (`private.admin_raise`, migration 20261229000000):
 * `message` is the code, `code` the SQLSTATE. `invalid_input` carries `detail` = `tenant_id` or `currency`.
 * `open_orders`: the tenant has an open order, so its currency cannot change yet.
 * Amendment 2 (migration 20261230000000): `slug_reserved`, `slug_taken` (`admin_create_tenant`),
 * `tenant_not_empty` (`admin_delete_tenant`), `invite_exists` (an open, unexpired invite for the tenant and
 * email), `invite_not_open` (the invite is already accepted or revoked). `invalid_input` carries the field in
 * `detail`: name, slug, timezone, currency, plan_code, email, tenant_id, invite_id, limit or offset.
 * Spec 010 (migration 20270101000000): `invite_rate_limited` (`admin_send_invite`: 5 sends of one invite in the
 * last hour) and `invite_demo_account` (`admin_invite_owner`: the email belongs to a demo-only account). Every
 * admin function takes the admin's user id first and is callable by the service role only; a non-admin id is
 * `forbidden` (42501).
 */
export const ADMIN_ERROR_CODES = {
  forbidden: "42501",
  invalid_input: "22023",
  not_found: "AD001",
  open_orders: "AD002",
  slug_reserved: "AD003",
  slug_taken: "AD004",
  tenant_not_empty: "AD005",
  invite_exists: "AD006",
  invite_not_open: "AD007",
  invite_rate_limited: "AD008",
  invite_demo_account: "AD009",
  /** Spec 009 amendment 3: invites to a deactivated restaurant (`admin_invite_owner`, `admin_send_invite`). */
  tenant_deactivated: "AD010",
  /** The demo tenant cannot be deactivated (`admin_set_tenant_active`); the nightly reset owns it. */
  tenant_is_demo: "AD011",
  /** `admin_mark_tenant_paid`: the date the admin saw is not the stored `next_billing_on` (a double click). */
  stale_billing: "AD012",
} as const;
export type AdminErrorCode = keyof typeof ADMIN_ERROR_CODES;

/**
 * Errors of `accept_invite` (`private.invite_raise`). The page shows one generic refusal; the codes stay distinct
 * so tests and logs can tell them apart. `invalid_input` carries `detail` = `invite_id` or `display_name`.
 */
export const INVITE_ERROR_CODES = {
  forbidden: "42501",
  invalid_input: "22023",
  email_not_verified: "IV001",
  invite_not_found: "IV002",
  invite_email_mismatch: "IV003",
  invite_accepted: "IV004",
  invite_revoked: "IV005",
  invite_not_sent: "IV006",
  invite_expired: "IV007",
  invite_demo: "IV008",
  invite_password_required: "IV009",
  /** Spec 006: the caller's membership is turned off; a manager turns it on, an invite never does. */
  member_turned_off: "IV010",
  /** Spec 009 amendment 3: the restaurant is deactivated, so an invite cannot be accepted. */
  tenant_deactivated: "IV011",
} as const;
export type InviteErrorCode = keyof typeof INVITE_ERROR_CODES;

/**
 * Roles a `tenant_invites` row may hold (spec 006, `private.is_staff_role`). Owners are invited by the platform
 * admin only. Kept in step with `private.is_staff_role` (006k added `kitchen`).
 */
export const INVITE_ROLES = ["owner", "manager", "host", "waiter", "kitchen"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];
/** Roles an owner or manager invites from `/manage/staff` (everything but `owner`). */
export const STAFF_INVITE_ROLES = ["manager", "host", "waiter", "kitchen"] as const;
export type StaffInviteRole = (typeof STAFF_INVITE_ROLES)[number];

/**
 * The plan feature a role needs before it can be invited, resent, accepted or assigned (`private.role_plan_feature`;
 * PL001 otherwise). `owner` has none.
 */
export const ROLE_PLAN_FEATURE = {
  manager: "menu_admin",
  host: "pos",
  waiter: "pos",
  kitchen: "kds",
} as const satisfies Record<StaffInviteRole, string>;

/** Roles a manager may invite or change (spec 006 Q-Z); an owner may do all of `STAFF_INVITE_ROLES`. */
export const MANAGER_MANAGED_ROLES = ["host", "waiter", "kitchen"] as const;

/** Invite emails (new invites and resends, revoked ones included) per tenant per rolling hour; MG013, detail `tenant`. */
export const INVITE_MAX_SENDS_PER_TENANT_HOUR = 20;

/** `touch_member_seen` writes "Last active" at most this often. */
export const MEMBER_SEEN_MIN_AGE_MINUTES = 5;

/**
 * Errors raised by the manage functions (`private.manage_raise`, migration 20270105000000): `message` is the code,
 * `code` the SQLSTATE; `detail` is noted per code. MG001 to MG009 are the spec's list (the later parts raise them);
 * MG010 to MG014 are the staff functions' own. MG015 and MG016 are the activity log's (006f, migration 20270112000100).
 * MG017 is the manage session gate (issue #167, migration 20270108000000).
 *   forbidden: not allowed; `detail` is role_rule (Q-Z), self, owner_invite or owner_role.
 *   invalid_input: `detail` is email, role, name, member_id, invite_id, active or already_member.
 *   last_owner (MG007): the change would leave no active owner.
 *   not_found (MG010): no such member or invite in this tenant.
 *   invite_exists (MG011), invite_not_open (MG012: accepted or revoked), invite_rate_limited (MG013: 5 sends of one invite an hour; detail `tenant`: 20 sends by the tenant an hour).
 *   demo_locked (MG014): the demo tenant's members and invites are read-only; `detail` is members, invites or
 *   demo_account (the invited email is a demo-only account).
 *   reauth_required (MG017, detail `reauth`): the caller has no live manage session for this restaurant (never opened,
 *   idle for 10 minutes, older than 8 hours, closed, or the membership changed). Open one with `manage_open_session`.
 *   The app maps it to the guard error `reauth_required` (`ManageAccessError`).
 *   activity_invalid_filter (MG015): `manage_activity_feed` refused a filter or the cursor; `detail` is range (from not
 *   before to, or more than 12 months apart), groups (unknown or empty), order_number (below 1) or cursor (partial, bad
 *   source or id). The UI says "Those filters aren't valid" and resets to the defaults.
 *   activity_order_not_found (MG016): `manage_order_timeline` found no such order in the tenant (404).
 * `feature_not_in_plan` (PL001, detail: the feature key) and `limit_reached` (PL002, detail `max_staff`) come from
 * `PLAN_ERROR_CODES`.
 */
export const MANAGE_ERROR_CODES = {
  forbidden: "42501",
  invalid_input: "22023",
  hours_overlap: "MG001",
  category_not_empty: "MG002",
  area_not_empty: "MG003",
  map_conflict: "MG004",
  stale_version: "MG005",
  table_in_use: "MG006",
  last_owner: "MG007",
  timezone_blocked: "MG008",
  too_many_public_dishes: "MG009",
  not_found: "MG010",
  invite_exists: "MG011",
  invite_not_open: "MG012",
  invite_rate_limited: "MG013",
  demo_locked: "MG014",
  activity_invalid_filter: "MG015",
  activity_order_not_found: "MG016",
  reauth_required: "MG017",
  /** Spec 009 amendment 3: `manage_invite_staff` on a deactivated restaurant (the rest of /manage gets 42501). */
  tenant_deactivated: "MG018",
} as const;
export type ManageErrorCode = keyof typeof MANAGE_ERROR_CODES;

/**
 * Tables, areas and map elements (spec 006 AC 14-18, migration 20270110000100). Details of the manage codes:
 *   area_not_empty (MG003): `tables` or `map_elements` (what is still in the area).
 *   map_conflict (MG004): `bounds` (off the grid) or `overlap` (on another active table or map element).
 *   stale_version (MG005): the `updated_at` that was read is not the stored one ("Someone else changed this; reload").
 *   table_in_use (MG006): `<holder>:<id>` with holder `order`, `booking`, `seated`, `called` or `queue_seated`, or
 *   `seats:<booking id>` when lowering the seats would leave a booking that has not ended (until its `ends_at`)
 *   without a table that fits. A `booking` holds the table until its `ends_at`, so a late guest keeps it.
 *   not_found (MG010): unknown, foreign or ARCHIVED row. invalid_input (22023): detail is the field; for a table also
 *   `label_taken` (another active table has the label),
 *   and the abuse caps `too_many_areas`, `too_many_tables`, `too_many_map_elements`. `limit_reached` (PL002, detail `max_areas`) comes from
 *   `PLAN_ERROR_CODES`.
 */
export const TABLE_HOLDERS = [
  "order",
  "booking",
  "seated",
  "called",
  "queue_seated",
  "seats",
] as const;
export type TableHolder = (typeof TABLE_HOLDERS)[number];
/** `manage_delete_table` returns one of these: archived when anything references the table, else deleted. */
export const DELETE_TABLE_RESULTS = ["deleted", "archived"] as const;
export type DeleteTableResult = (typeof DELETE_TABLE_RESULTS)[number];
/** Grid bounds of an area (`areas_grid_*_range`), seats and size limits of `manage_upsert_table`. */
export const AREA_GRID_MIN = 4;
export const AREA_GRID_MAX = 200;
export const TABLE_LABEL_MAX = 40;
export const TABLE_SEATS_MAX = 99;
export const TABLE_SIZE_MAX = 20;
export const MAP_ELEMENT_SIZE_MAX = 200;
export const MAP_ELEMENT_LABEL_MAX = 40;
/** Fixed abuse caps (not plan limits): areas and active tables per tenant, map elements per area. Beyond them: 22023 `too_many_areas` / `too_many_tables` / `too_many_map_elements`. */
export const MAX_AREAS_PER_TENANT = 20;
export const MAX_TABLES_PER_TENANT = 100;
export const MAX_MAP_ELEMENTS_PER_AREA = 100;
/** The position a writer accepts (anything past the grid is MG004 `bounds`, not `invalid_input`). */
export const TABLES_POSITION_MAX = 1000;
/** The private Realtime topic of table, area and map element changes; event `tables`, payload `TablesEvent`. */
export const TABLES_REALTIME_EVENT = "tables";
export const tablesTopic = (tenantId: string) => `tenant:${tenantId}:tables`;
export const TABLES_EVENT_KINDS = ["area", "table", "map_element"] as const;
export const TABLES_EVENT_ACTIONS = ["created", "updated", "moved", "deleted", "archived"] as const;

/** An invite is valid for this long after it is sent (`admin_send_invite`). */
export const INVITE_VALID_DAYS = 7;
/** Sends of one invite allowed per hour (`admin_send_invite`, then `invite_rate_limited`). */
export const INVITE_MAX_SENDS_PER_HOUR = 5;

/**
 * Errors raised by the account functions (`private.account_raise`, migration 20261231000000): `message` is the
 * code, `code` the SQLSTATE. `invalid_input` carries `detail` = `name`.
 * `demo_account_locked`: the caller belongs only to demo restaurants (`update_my_display_name`).
 * `too_many_attempts`: `verify_my_password` saw 5 wrong passwords in 15 minutes. A wrong password is not an
 * error: it returns false.
 * The `auth.users` trigger raises `demo_account_locked` with SQLSTATE 42501 for a direct password change.
 */
export const ACCOUNT_ERROR_CODES = {
  forbidden: "42501",
  invalid_input: "22023",
  demo_account_locked: "AC001",
  too_many_attempts: "PW001",
} as const;
export type AccountErrorCode = keyof typeof ACCOUNT_ERROR_CODES;

/** `user_settings.theme` values; 'system' follows `prefers-color-scheme`. */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "system";

/** Display name length (`update_my_display_name`), trimmed. */
export const DISPLAY_NAME_MAX = 40;
/** New password length. 72 is bcrypt's limit (Supabase Auth refuses more). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 72;

/**
 * The ISO 4217 codes `set_tenant_currency` accepts (table `private.iso_currencies`, active codes in
 * December 2026; no funds, metals or test codes). Must match the migration: a test compares them.
 */
export const ISO_4217_CODES: readonly string[] =
  "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VED VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG".split(
    " ",
  );

/**
 * Slugs `admin_create_tenant` refuses (`private.is_reserved_slug`), plus any slug starting with
 * `RESERVED_SLUG_PREFIX`. A superset of `RESERVED_SUBDOMAINS`: `demo` and the prefix are here only, because
 * `tenant-host.ts` must keep resolving `demo.<root>` and `e2e-*.<root>`. A test compares this with the migration.
 */
export const RESERVED_TENANT_SLUGS = [
  "www",
  "dashboard",
  "api",
  "admin",
  "app",
  "r",
  "auth",
  "login",
  "demo",
] as const;
export const RESERVED_SLUG_PREFIX = "e2e-";

/** Same rule as `private.is_reserved_slug`. The database stays the authority (`slug_reserved`). */
export function isReservedTenantSlug(slug: string): boolean {
  return (
    (RESERVED_TENANT_SLUGS as readonly string[]).includes(slug) ||
    slug.startsWith(RESERVED_SLUG_PREFIX)
  );
}

/** The state `admin_list_invites` computes for each invite. `open_unsent` has no expiry until spec 010 sends it. */
export const INVITE_STATES = [
  "open_unsent",
  "open_sent",
  "accepted",
  "expired",
  "revoked",
] as const;
export type InviteState = (typeof INVITE_STATES)[number];

/** `admin_list_tenants().owner_state`. */
export const OWNER_STATES = ["has_owner", "invite_open", "no_owner"] as const;
export type OwnerState = (typeof OWNER_STATES)[number];

/**
 * Spec 009 amendment 3: billing by hand. The period of a subscription; null while "Billing not set" or complimentary.
 * `private.billing_next_date` and the TypeScript twin `nextBillingDate` add one of these, on the anchor day.
 */
export const BILLING_PERIODS = ["monthly", "yearly"] as const;
export type BillingPeriod = (typeof BILLING_PERIODS)[number];

/** The derived billing state (never stored): `admin_list_tenants().billing_state`, `private.billing_state`. */
export const BILLING_STATES = ["complimentary", "not_set", "overdue", "due_soon", "ok"] as const;
export type BillingState = (typeof BILLING_STATES)[number];

/** A date is "due soon" from today up to this many days ahead (inclusive). */
export const BILLING_DUE_SOON_DAYS = 7;

/** `admin_list_tenants(p_billing)`: all, or one state. `ok` is not a filter. */
export const BILLING_FILTERS = ["all", "due_soon", "overdue", "complimentary", "not_set"] as const;
export type BillingFilter = (typeof BILLING_FILTERS)[number];

/** `admin_list_tenants(p_status)`. The admin page defaults to `active`; the function defaults to `all`. */
export const TENANT_STATUS_FILTERS = ["active", "deactivated", "all"] as const;
export type TenantStatusFilter = (typeof TENANT_STATUS_FILTERS)[number];

/** The longest reason an admin may give when deactivating a restaurant (`admin_set_tenant_active`). */
export const DEACTIVATION_REASON_MAX = 200;

/** `admin_usage(p_days)`: the only windows (service days ending today). Anything else is `invalid_input`, detail `days`. */
export const USAGE_WINDOW_DAYS = [7, 30, 90] as const;
export type UsageWindowDays = (typeof USAGE_WINDOW_DAYS)[number];

/** `admin_usage_history(p_months)`: 1 to this many months. */
export const USAGE_HISTORY_MAX_MONTHS = 24;

/** Page size of the admin tenant list (`admin_list_tenants` default and the upper bound it accepts). */
export const ADMIN_LIST_PAGE_SIZE = 50;
export const ADMIN_LIST_MAX_LIMIT = 200;

/**
 * Reservations (spec 004). Each list mirrors the SQL it names in
 * supabase/migrations/20270103000000_reservations_schema.sql; `schemas/reservations.test.ts` reads the
 * migrations to prove it.
 */

/** `reservations.status`. There is no "completed": a seated booking stays seated. */
export const RESERVATION_STATUSES = [
  "requested",
  "booked",
  "seated",
  "cancelled",
  "declined",
  "no_show",
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/** What `reservation_lookup` returns as `status`: a booking status, or `ended` for an erased booking (spec 007 AC 5). */
export const RESERVATION_LOOKUP_STATUSES = [...RESERVATION_STATUSES, "ended"] as const;
export type ReservationLookupStatus = (typeof RESERVATION_LOOKUP_STATUSES)[number];

/** `reservations.source`. */
export const RESERVATION_SOURCES = ["online", "staff"] as const;
export type ReservationSource = (typeof RESERVATION_SOURCES)[number];

/** `reservations.notify_channel` and `notifications.channel`. */
export const NOTIFY_CHANNELS = ["email", "phone"] as const;
export type NotifyChannel = (typeof NOTIFY_CHANNELS)[number];

/** `notifications.status`. `sent` is final; `held` is a row that is deliberately not sent (demo, no provider). */
export const NOTIFICATION_STATUSES = ["queued", "sending", "held", "sent", "failed"] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/**
 * `notifications.template`. The SQL stores the template and `params` (a decline or cancel reason,
 * `change` = time | table, `previous_starts_at`); the app renders the text from them and the reservation row.
 */
export const NOTIFICATION_TEMPLATES = [
  "reservation_confirmed",
  "reservation_requested",
  "reservation_declined",
  "reservation_cancelled",
  "reservation_changed",
] as const;
export type NotificationTemplate = (typeof NOTIFICATION_TEMPLATES)[number];

/** `reservation_events.action`. */
export const RESERVATION_EVENT_ACTIONS = [
  "created",
  "confirmed",
  "declined",
  "table_assigned",
  "changed",
  "arrived",
  "no_show",
  "cancelled",
  /** Spec 007: staff erased the guest's details ("Erase guest details"); no details. */
  "erased",
] as const;
export type ReservationEventAction = (typeof RESERVATION_EVENT_ACTIONS)[number];

/** Why a time cannot be booked, in the order the rules apply (spec AC 3). `null` means free. */
export const SLOT_REASONS = ["past", "too_soon", "closed", "full"] as const;
export type SlotReason = (typeof SLOT_REASONS)[number];

/** The Realtime actions of `tenant:<id>:reservations` payloads (`reservation_events.action` plus none else). */
export const RESERVATION_REALTIME_ACTIONS = RESERVATION_EVENT_ACTIONS;

/**
 * Errors raised by the reservation functions (`private.res_raise`, last redefined in 20270114000100): `message` is the
 * code, `code` the SQLSTATE; `detail` is noted per code there. `feature_not_in_plan` (PL001) comes from the plan
 * guard (`PLAN_ERROR_CODES`). A raw 23P01 (exclusion violation) is what a direct insert gets; every writer maps it
 * to `slot_taken` ("That time was just taken").
 */
export const RESERVATION_ERROR_CODES = {
  forbidden: "42501",
  invalid_input: "22023",
  not_found: "RS001",
  booking_closed: "RS002",
  slot_unavailable: "RS003",
  slot_taken: "RS004",
  table_unavailable: "RS005",
  table_occupied: "RS006",
  invalid_transition: "RS007",
  limit_reached: "RS008",
  too_early: "RS009",
  already_started: "RS010",
  /** Spec 009 amendment 3: a new booking on a deactivated restaurant. The guest's own link still works. */
  tenant_deactivated: "RS011",
  /** Spec 007: `reservation_erase_guest` on a booking that has not ended ("Cancel the booking first"). */
  booking_not_ended: "RS012",
} as const;
export type ReservationErrorCode = keyof typeof RESERVATION_ERROR_CODES;

/** SQLSTATE of an exclusion constraint violation: two booked/seated rows overlapping on one table. */
export const EXCLUSION_VIOLATION_SQLSTATE = "23P01";

/** Column and argument limits. Mirror the SQL checks and the checks inside the functions. */
export const RESERVATION_NAME_MAX = 60;
export const RESERVATION_NOTE_MAX = 300;
export const RESERVATION_REASON_MAX = 200;
/** `reservations_duration_valid` and `reservation_settings.duration`, in minutes. */
export const RESERVATION_DURATION_MIN = 30;
export const RESERVATION_DURATION_MAX = 300;
export const RESERVATION_MIN_LEAD_MAX = 2880;
export const RESERVATION_HORIZON_DAYS_MAX = 60;
export const RESERVATION_MAX_PARTY_MAX = 50;
export const RESERVATION_AUTO_CONFIRM_MAX_MAX = 50;
/** `reservations.party` upper bound (staff may book up to the biggest table). */
export const RESERVATION_PARTY_MAX = 99;
/** Defaults of `reservation_settings` (a pgTAP test keeps `private.res_settings` equal). */
export const RESERVATION_SETTINGS_DEFAULTS = {
  duration: 120,
  min_lead: 60,
  horizon_days: 14,
  max_party: 8,
  auto_confirm_max: 6,
  accepting: true,
} as const;
/** A booking holds its table this long, and no-show is allowed this many minutes after the start. */
export const NO_SHOW_GRACE_MINUTES = 15;
/** A guest gets at most this many future active bookings per phone and per email at one restaurant. */
export const MAX_ACTIVE_BOOKINGS_PER_CONTACT = 2;
/** Tenant-wide caps inside `reservation_create_guest` (detail `rate` and `requests` of `limit_reached`). */
export const MAX_ONLINE_BOOKINGS_PER_HOUR = 60;
export const MAX_OPEN_ONLINE_REQUESTS = 20;
/** The private manage token: 128 random bits as 32 lower-case hex characters. */
export const MANAGE_TOKEN_PATTERN = /^[0-9a-f]{32}$/;

/** `tenants.country` and `private.country_phone_rules`: the countries of `PHONE_COUNTRIES` (phone.ts). */
export const TENANT_COUNTRIES = [
  "RO",
  "MD",
  "BG",
  "HU",
  "PL",
  "DE",
  "AT",
  "FR",
  "ES",
  "PT",
  "IT",
  "NL",
  "BE",
  "GR",
  "IE",
  "GB",
] as const;
export type TenantCountry = (typeof TENANT_COUNTRIES)[number];

/**
 * Queue (spec 005). Each list mirrors the SQL it names in supabase/migrations/20270104000000_queue_schema.sql and
 * 20270104000100_queue_functions.sql; `schemas/queue.test.ts` reads the migrations to prove it.
 */

/** `queue_entries.status`. `expired` is persisted by the next writer; reads report it lazily (spec AC 12). */
export const QUEUE_STATUSES = [
  "waiting",
  "called",
  "seated",
  "no_show",
  "left",
  "removed",
  "expired",
] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

/** What `queue_live` returns as `status`: an entry status, or `ended` for an erased entry (spec 007 AC 5). */
export const QUEUE_LIVE_STATUSES = [...QUEUE_STATUSES, "ended"] as const;
export type QueueLiveStatus = (typeof QUEUE_LIVE_STATUSES)[number];

/** `queue_entries.source`: a guest on the public page, or a walk-in added by staff. */
export const QUEUE_SOURCES = ["online", "door"] as const;
export type QueueSource = (typeof QUEUE_SOURCES)[number];

/** `queue_events.action` and the `action` of the `tenant:<id>:queue` Realtime payload (`expired` is by `system`). */
export const QUEUE_EVENT_ACTIONS = [
  "joined",
  "called",
  "seated",
  "no_show",
  "left",
  "removed",
  "expired",
  "moved",
] as const;
export type QueueEventAction = (typeof QUEUE_EVENT_ACTIONS)[number];

/** `notifications.channel` once the queue is in: the reservation channels plus `push`. */
export const NOTIFICATION_CHANNELS = [...NOTIFY_CHANNELS, "push"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** `notifications.template` of a queue row. `params`: `table_label` when the call named a table. */
export const QUEUE_NOTIFICATION_TEMPLATES = ["queue_called"] as const;
export type QueueNotificationTemplate = (typeof QUEUE_NOTIFICATION_TEMPLATES)[number];

/** Every value `notifications.template` accepts (reservations and the queue). */
export const ALL_NOTIFICATION_TEMPLATES = [
  ...NOTIFICATION_TEMPLATES,
  ...QUEUE_NOTIFICATION_TEMPLATES,
] as const;

/** `notifications.recipient` of a push row: never the endpoint (it lives in `queue_entry_secrets`). */
export const PUSH_NOTIFICATION_RECIPIENT = "push";

/**
 * Errors raised by the queue functions (`private.qu_raise`, migration 20270104000100): `message` is the code,
 * `code` the SQLSTATE; `detail` is noted per code there. `feature_not_in_plan` (PL001) comes from the plan guard.
 */
export const QUEUE_ERROR_CODES = {
  forbidden: "42501",
  invalid_input: "22023",
  not_found: "QU001",
  queue_closed: "QU002",
  queue_full: "QU003",
  limit_reached: "QU004",
  invalid_transition: "QU005",
  table_unavailable: "QU006",
  table_occupied: "QU007",
  too_early: "QU008",
  invalid_subscription: "QU009",
  /** Spec 009 amendment 3: a new join, or a read of the public queue, on a deactivated restaurant. */
  tenant_deactivated: "QU010",
} as const;
export type QueueErrorCode = keyof typeof QUEUE_ERROR_CODES;

/** `queue_closed` details: the queue is switched off, or the restaurant is outside its opening hours. */
export const QUEUE_CLOSED_DETAILS = ["not_accepting", "hours"] as const;
/** `limit_reached` details of the queue: the phone already holds an active entry, or the hourly cap was hit. */
export const QUEUE_LIMIT_DETAILS = ["phone", "rate"] as const;
/** `invalid_subscription` details: the part of the Web Push subscription that failed (spec AC 9). */
export const QUEUE_SUBSCRIPTION_DETAILS = ["endpoint", "p256dh", "auth"] as const;

/** Column and argument limits. Mirror the SQL checks and the checks inside the functions. */
export const QUEUE_NAME_MAX = 30;
export const QUEUE_REASON_MAX = 200;
export const QUEUE_PARTY_MAX = 99;
export const QUEUE_MAX_WAITING_MAX = 200;
export const QUEUE_MAX_PARTY_MAX = 50;
export const QUEUE_AVG_TURN_MIN = 5;
export const QUEUE_AVG_TURN_MAX = 240;
export const QUEUE_CALL_TIMEOUT_MAX = 120;
/** Defaults of `queue_settings` (a pgTAP test keeps `private.qu_settings` equal). */
export const QUEUE_SETTINGS_DEFAULTS = {
  accepting: true,
  max_waiting: 30,
  max_party: 8,
  avg_turn_minutes: 60,
  call_timeout_minutes: 10,
} as const;
/** Tenant-wide cap inside `queue_join` (detail `rate` of `limit_reached`): online joins per hour, any status. */
export const MAX_ONLINE_QUEUE_JOINS_PER_HOUR = 60;
/** A demo tenant's entry expires this long after joining (or at the end of its row, if earlier). */
export const DEMO_QUEUE_EXPIRY_MINUTES = 30;
/** The entrance screen cuts the first word of a name to this many characters, and lists this many waiting groups. */
export const QUEUE_SCREEN_NAME_MAX = 12;
export const QUEUE_SCREEN_NEXT_COUNT = 5;
/** The queue's live token is the same 128-bit hex as a reservation's manage token. */
export const QUEUE_TOKEN_PATTERN = MANAGE_TOKEN_PATTERN;

/** The menu section on the public page (spec 006 AC 13a): at most this many dishes, a title of at most this many characters. */
export const PUBLIC_PAGE_MENU_MAX_ITEMS = 4;
export const PUBLIC_PAGE_MENU_TITLE_MAX = 30;
/** Shown when the published title is null. */
export const PUBLIC_PAGE_MENU_DEFAULT_TITLE = "From the menu";

/** Longest range `stats_range` accepts, in days (the Month tab asks for the last 30 service days). Spec 006 AC 31. */
export const STATS_RANGE_MAX_DAYS = 31;
/** Items listed under "top items" (spec 006 AC 30). */
export const STATS_TOP_ITEMS = 5;

/**
 * The activity log (spec 006 amendment 1, part 006f; migrations 20270112000000 to 20270112000200).
 * Filter groups of `manage_activity_feed`, all shown by default. `orders`, `lines`, `kitchen`, `payments` and `tables`
 * (tables, areas and map elements) are actions of `tenant_activity`; `bookings` and `queue` are the reservation and
 * queue events, present on the Full plan only. `ACTIVITY_GROUP_ACTIONS` is the same mapping as the database's.
 */
export const ACTION_GROUPS = [
  "orders",
  "lines",
  "kitchen",
  "payments",
  "tables",
  "bookings",
  "queue",
] as const;
export type ActionGroup = (typeof ACTION_GROUPS)[number];

/** Actions written to `tenant_activity` (its check constraint). `order_moved` is reserved for spec 011. */
export const ACTIVITY_ACTIONS = [
  "order_opened",
  "guests_changed",
  "bill_requested",
  "bill_request_cleared",
  "split_set",
  "split_cleared",
  "order_closed",
  "order_cancelled",
  "order_moved",
  "lines_added",
  "line_changed",
  "line_removed",
  "lines_sent",
  "lines_status",
  "ticket_bumped",
  "ticket_recalled",
  "line_voided",
  "payment_recorded",
  "payment_voided",
  "table_created",
  "table_renamed",
  "table_moved",
  "table_resized",
  "seats_changed",
  "table_archived",
  "table_deleted",
  "table_code_replaced",
  "area_created",
  "area_renamed",
  "area_resized",
  "area_deleted",
  "element_added",
  "element_moved",
  "element_removed",
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

export const ACTIVITY_GROUP_ACTIONS = {
  orders: [
    "order_opened",
    "guests_changed",
    "bill_requested",
    "bill_request_cleared",
    "split_set",
    "split_cleared",
    "order_closed",
    "order_cancelled",
    "order_moved",
  ],
  lines: ["lines_added", "line_changed", "line_removed", "lines_sent", "line_voided"],
  kitchen: ["lines_status", "ticket_bumped", "ticket_recalled"],
  payments: ["payment_recorded", "payment_voided"],
  tables: [
    "table_created",
    "table_renamed",
    "table_moved",
    "table_resized",
    "seats_changed",
    "table_archived",
    "table_deleted",
    "table_code_replaced",
    "area_created",
    "area_renamed",
    "area_resized",
    "area_deleted",
    "element_added",
    "element_moved",
    "element_removed",
  ],
} as const satisfies Record<string, readonly ActivityAction[]>;

/** Where a feed row comes from. `reservation` and `queue` rows keep the action names of their own event tables. */
export const ACTIVITY_SOURCES = ["activity", "reservation", "queue"] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];
export const ACTIVITY_ACTOR_KINDS = ["member", "admin", "system", "guest"] as const;
export type ActivityActorKind = (typeof ACTIVITY_ACTOR_KINDS)[number];
export const ACTIVITY_ENTITIES = [
  "order",
  "order_line",
  "payment",
  "table",
  "area",
  "map_element",
  "reservation",
  "queue_entry",
] as const;
export type ActivityEntity = (typeof ACTIVITY_ENTITIES)[number];
/** The label of an admin row (there is no admin profile with a name). */
export const ACTIVITY_ADMIN_LABEL = "Platform admin";
/** Rows per page, and the longest range and age the feed accepts or returns, in months. */
export const ACTIVITY_PAGE_SIZE = 50;
export const ACTIVITY_WINDOW_MONTHS = 12;
/** The longest cursor id the function accepts (a uuid is 36, a padded activity id 19). */
export const ACTIVITY_CURSOR_ID_MAX = 64;

// ------------------------------------------------------------------ guest-data erasure and rate limits (spec 007)

/**
 * `private.erase_guest_data` erases a booking or queue entry whose end is at least this many hours old, so each row is
 * gone between 23 and 24 hours after its end (spec 007 AC 2).
 */
export const GUEST_DATA_ERASE_AFTER_HOURS = 23; // equals `interval '23 hours'` in private.erase_guest_data (rate-limits.test.ts checks)
/** The one promise of every guest-facing text: "within 24 hours after your visit". */
export const GUEST_DATA_PROMISE_HOURS = 24;

/** One limit: at most `limit` attempts per fixed window of `windowSeconds` (`public.rate_limit_take`). */
export type RateLimitRule = { readonly limit: number; readonly windowSeconds: number };

const FIFTEEN_MINUTES = 15 * 60;
const ONE_HOUR = 60 * 60;

/**
 * Spec 007 AC 10: attempts per window, counting successful attempts too. The key of each entry is the `bucket` passed to
 * `rate_limit_take`; the key hash is the HMAC of the client IP, the lower-cased email or the user id (never stored raw).
 * `.ip` buckets are per client IP, `.email` and `.user` per target. A change is a one-line edit here.
 * `rate_limit_take` takes `limit` 1 to 100000 and `windowSeconds` 1 to 86400.
 */
export const RATE_LIMITS = {
  "signin.ip": { limit: 20, windowSeconds: FIFTEEN_MINUTES },
  "signin.email": { limit: 10, windowSeconds: FIFTEEN_MINUTES },
  "admin-signin.ip": { limit: 10, windowSeconds: FIFTEEN_MINUTES },
  "admin-signin.email": { limit: 5, windowSeconds: FIFTEEN_MINUTES },
  "manage-reauth.ip": { limit: 20, windowSeconds: FIFTEEN_MINUTES },
  "manage-reauth.user": { limit: 10, windowSeconds: FIFTEEN_MINUTES },
  "forgot-password.ip": { limit: 5, windowSeconds: ONE_HOUR },
  "forgot-password.email": { limit: 3, windowSeconds: ONE_HOUR },
  "invite-accept.ip": { limit: 20, windowSeconds: ONE_HOUR },
  "demo-login.ip": { limit: 30, windowSeconds: ONE_HOUR },
  /** 10 per hour per client IP and restaurant; the key is the IP and the tenant slug together. */
  "booking.ip-tenant": { limit: 10, windowSeconds: ONE_HOUR },
  "booking.ip": { limit: 30, windowSeconds: ONE_HOUR },
  "guest-cancel.ip": { limit: 30, windowSeconds: ONE_HOUR },
  /** 30 per hour per client IP and restaurant (guests share the restaurant's Wi-Fi); spec 005's 60 per tenant still bounds a bot. */
  "queue-join.ip-tenant": { limit: 30, windowSeconds: ONE_HOUR },
  "queue-join.ip": { limit: 30, windowSeconds: ONE_HOUR },
  "queue-leave.ip": { limit: 30, windowSeconds: ONE_HOUR },
  "queue-push.ip": { limit: 30, windowSeconds: ONE_HOUR },
  /** Spec 008 AC 14: 30 per hour per client IP and restaurant (guests share the Wi-Fi); the database caps a restaurant at 300 new requests an hour. */
  "guest-request.ip-tenant": { limit: 30, windowSeconds: ONE_HOUR },
  "guest-request.ip": { limit: 60, windowSeconds: ONE_HOUR },
  "guest-request-cancel.ip": { limit: 30, windowSeconds: ONE_HOUR },
} as const satisfies Record<string, RateLimitRule>;
export type RateLimitBucket = keyof typeof RATE_LIMITS;

/** The app-level error a Server Action returns over the limit (never an HTML 429): spec 007 AC 11. */
export const RATE_LIMITED_CODE = "RATE_LIMITED";

/**
 * Spec 008 (guest requests; migrations 20270116000000 to 20270116000300): errors raised by `private.gr_raise`.
 * `message` is the name, `code` the SQLSTATE; `forbidden`, `invalid_input` and the plan and tenant errors
 * (`feature_not_in_plan` PL001, `tenant_deactivated` QU010) are the existing ones. The staff functions also
 * raise `POS01` stale_version, `POS02` invalid_transition and `POS10` not_found (POS_ERROR_CODES); the manage
 * functions `MG017` reauth_required and `MG010` not_found (detail `table`).
 * `already_taken` carries the taker's display name in `detail`. `not_cancellable` is also a wrong secret or an unknown request.
 */
export const GUEST_REQUEST_ERROR_CODES = {
  forbidden: "42501",
  invalid_input: "22023",
  /** Unknown, replaced or another restaurant's table token, an archived or deleted table, an unknown slug. */
  not_found: "GR001",
  /** Outside the opening hours and the table has no open order (not for the demo). */
  closed: "GR002",
  /** A bill request at a table with no open order. */
  no_open_order: "GR003",
  already_taken: "GR004",
  not_cancellable: "GR005",
  /** More than `GUEST_REQUEST_TENANT_HOURLY_CAP` new requests in the restaurant within an hour. */
  limit_reached: "GR006",
  invalid_assignee: "GR007",
} as const;
export type GuestRequestErrorCode = keyof typeof GUEST_REQUEST_ERROR_CODES;

export const GUEST_REQUEST_KINDS = ["call", "bill", "extras"] as const;
export type GuestRequestKind = (typeof GUEST_REQUEST_KINDS)[number];
export const GUEST_REQUEST_STATUSES = ["open", "taken", "done", "cancelled", "expired"] as const;
export type GuestRequestStatus = (typeof GUEST_REQUEST_STATUSES)[number];
export const GUEST_REQUEST_EXTRAS = ["water", "cutlery", "napkins", "high_chair"] as const;
export type GuestRequestExtra = (typeof GUEST_REQUEST_EXTRAS)[number];
export const GUEST_REQUEST_PAYMENTS = ["card", "cash"] as const;
export type GuestRequestPayment = (typeof GUEST_REQUEST_PAYMENTS)[number];

/** AC 20: an open request nobody took expires after this many minutes; a taken one is closed as done after the second. Mirrors `private.guest_request_state`. */
export const GUEST_REQUEST_OPEN_EXPIRY_MINUTES = 30;
export const GUEST_REQUEST_TAKEN_EXPIRY_MINUTES = 60;
/** AC 14: new requests per restaurant per hour, merges not counted. Mirrors `guest_request_create`. */
export const GUEST_REQUEST_TENANT_HOURLY_CAP = 300;
/** AC 9: how long the guest page shows "Done at ..." after a request is done. */
export const GUEST_REQUEST_DONE_VISIBLE_MINUTES = 10;

/** AC 1: 128 random bits as 22 base64url characters. Mirrors the check of `table_codes.token`. */
export const TABLE_CODE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;
