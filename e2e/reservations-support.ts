import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, type Browser, type Locator, type Page, type ViewportSize } from "@playwright/test";
import { TENANT_ID, cleanTables, localSupabaseUrl } from "./pos-support";

// Helpers of the reservations e2e (spec 004, plan E6). The tests never depend on the time of day: they pick days
// and times from the availability the guest page itself uses, prefer days after tomorrow, and create or remove
// their bookings through two fixture-only SQL functions (supabase/seed-fixtures.sql), because service_role has no
// insert or delete on the reservation tables. Every guest of these tests is named "E2E Res ...", which is what
// the cleanup deletes.

/** The fixture restaurant: opening hours, tables of 1 to 10 seats, auto-confirm up to 4, 90-minute bookings. */
export const SLUG = "barul-vechi" as const;
/** The Menu-plan fixture: no reservations feature. */
export const MENU_SLUG = "e2e-menu";
/** The fixtures' time zone (every seeded restaurant is on Europe/Bucharest). */
export const TZ = "Europe/Bucharest";
export const NAME = "E2E Res";

/** Tables of the Sala mare used by these tests (ids from seed-fixtures.sql). None is used by the POS specs. */
export const TABLE = {
  "4": "d0000000-0000-0000-0002-000000000004",
  "6": "d0000000-0000-0000-0002-000000000006",
  "7": "d0000000-0000-0000-0002-000000000007",
} as const;

function key(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see apps/web/.env.local and the CI env export)`);
  return v;
}

function service(): SupabaseClient {
  return createClient(localSupabaseUrl(), key("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function anon(): SupabaseClient {
  return createClient(localSupabaseUrl(), key("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// ---- time -------------------------------------------------------------------------------------------------

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clockFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** The restaurant's local date, `YYYY-MM-DD`. */
export const localDay = (d: Date): string => dayFormat.format(d);
/** The restaurant's local clock time, `HH:MM`. */
export const localClock = (d: Date): string => clockFormat.format(d);
/** Whole calendar days from one local date to another. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const addDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const minutesFromNow = (minutes: number): Date => new Date(Date.now() + minutes * 60_000);

// ---- data -------------------------------------------------------------------------------------------------

/** A fresh fictional phone per call, so the "2 future bookings per phone" limit never trips. */
export function guestPhone(): { typed: string; stored: string } {
  const d = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
  const a = `7${d(2)}`;
  const b = d(3);
  const c = d(3);
  return { typed: `+40 ${a} ${b} ${c}`, stored: `+40${a}${b}${c}` };
}

export const guestEmail = (tag: string) =>
  `e2e-res-${tag}-${randomBytes(3).toString("hex")}@example.com`;

export type Slot = {
  day: string;
  startsAt: string;
  time: string;
  /** The local date the day offsets were counted from (a day chip's index is its distance from this date). */
  today: string;
};

/**
 * The first bookable time for a party, from `fromOffset` days after today on, read from the same public
 * function the guest page calls (so closed days and the lead time are handled).
 */
export async function firstFreeSlot(
  slug: string,
  party: number,
  fromOffset: number,
  opts: { skipTimes?: readonly string[] } = {},
): Promise<Slot> {
  const db = anon();
  const today = localDay(new Date());
  for (let n = fromOffset; n < fromOffset + 21; n++) {
    const day = addDays(today, n);
    const res = await db.rpc("reservation_availability", {
      p_slug: slug,
      p_day: day,
      p_party: party,
    });
    if (res.error) throw new Error(`availability ${day}: ${res.error.message}`);
    const rows = res.data as { starts_at: string; local_time: string; available: boolean }[];
    const free = rows.find((r) => r.available && !opts.skipTimes?.includes(r.local_time));
    if (free) return { day, startsAt: free.starts_at, time: free.local_time, today };
  }
  throw new Error(`no free time for ${slug}, party ${party}, from +${fromOffset} days`);
}

export type NewBooking = {
  slug?: string;
  startsAt: Date | string;
  party?: number;
  name: string;
  table: string | null;
  status?: "booked" | "requested" | "seated" | "cancelled";
  channel?: "email" | "phone";
  email?: string | null;
  phone?: string;
  minutes?: number;
};

/** A booking created directly (past ones too). Returns its row id, the stored phone and the private token. */
export async function insertBooking(b: NewBooking) {
  const token = randomBytes(16).toString("hex");
  const phone = b.phone ?? guestPhone().stored;
  const channel = b.channel ?? "email";
  const email = b.email === undefined ? (channel === "email" ? guestEmail("seed") : null) : b.email;
  const res = await service().rpc("e2e_res_insert", {
    p_slug: b.slug ?? SLUG,
    p_starts_at: new Date(b.startsAt).toISOString(),
    p_party: b.party ?? 2,
    p_name: b.name,
    p_phone: phone,
    p_email: email,
    p_channel: channel,
    p_status: b.status ?? "booked",
    p_table_label: b.table,
    p_token: token,
    p_minutes: b.minutes ?? 90,
  });
  if (res.error) throw new Error(`insert booking: ${res.error.message}`);
  return { id: res.data as string, token, phone };
}

/** Remove every "E2E Res" booking of the restaurant, the outbox rows and events with them, and the orders that
 * Arrived opened on their tables. Safe to run twice. */
export async function cleanupReservations(slug: string = SLUG): Promise<void> {
  const res = await service().rpc("e2e_res_cleanup", { p_slug: slug });
  if (res.error) throw new Error(`cleanup reservations: ${res.error.message}`);
  const tables = res.data as string[];
  if (tables.length > 0) await cleanTables(tables);
}

export type ReservationRow = {
  id: string;
  status: string;
  table_id: string | null;
  party: number;
  starts_at: string;
};

/** A booking by guest name (assertions only; the service role may read, never write). */
export async function bookingByName(
  name: string,
  slug: string = SLUG,
): Promise<ReservationRow | null> {
  const tenant = slug === SLUG ? TENANT_ID[SLUG] : null;
  let q = service()
    .from("reservations")
    .select("id,status,table_id,party,starts_at")
    .eq("name", name);
  if (tenant) q = q.eq("tenant_id", tenant);
  const res = await q.limit(1);
  if (res.error) throw new Error(`read booking: ${res.error.message}`);
  return (res.data[0] as ReservationRow | undefined) ?? null;
}

/** The outbox rows of a booking (assertions only). */
export async function outboxOf(reservationId: string) {
  const res = await service()
    .from("notifications")
    .select("template,status")
    .eq("reservation_id", reservationId);
  if (res.error) throw new Error(`read outbox: ${res.error.message}`);
  return res.data as { template: string; status: string }[];
}

// ---- guest page -------------------------------------------------------------------------------------------

export type GuestDetails = {
  name: string;
  phone: string;
  email?: string;
  note?: string;
};

/**
 * The guest form for a chosen slot: party, day chip, time, details, submit. Day chips start at today, so the
 * chip of a day is its distance from today.
 */
export async function bookAsGuest(
  page: Page,
  slug: string,
  slot: Slot,
  party: number,
  who: GuestDetails,
) {
  await page.goto(`/r/${slug}/book`);
  const more = page.getByRole("button", { name: "More guests" });
  for (let i = 2; i < party; i++) await more.click();
  await expect(page.getByTestId("party-value")).toContainText(String(party));
  const chip = page.getByRole("group", { name: "Day" }).getByRole("button");
  await chip.nth(daysBetween(slot.today, slot.day)).click();
  await page.getByRole("button", { name: new RegExp(`^${slot.time}$`) }).click();
  await page.locator("#book-name").fill(who.name);
  await page.locator("#book-phone").fill(who.phone);
  if (who.email) await page.locator("#book-email").fill(who.email);
  if (who.note) await page.locator("#book-note").fill(who.note);
  await page.getByRole("button", { name: /^Book for .*, \d\d:\d\d$/ }).click();
}

/** The heading of the private link page (`main` of the page on screen: Next keeps the previous one in the DOM). */
export const linkTitle = (page: Page): Locator =>
  page.locator("main:has(#booking-title)").locator("#booking-title");

// ---- staff screen -----------------------------------------------------------------------------------------

/** `/pos/reservations` of the fixture restaurant, with the Realtime channel live. */
export async function openStaffScreen(page: Page, slug: string = SLUG) {
  await page.goto(`/r/${slug}/pos/reservations`);
  await expect(page.getByRole("heading", { level: 1, name: "Reservations" })).toBeVisible();
  await expect(page.getByRole("status").getByText("Live")).toBeVisible();
}

/** Step the day picker to the local day of `startsAt` (from today; only forward, the picker starts at today). */
export async function goToDayOf(page: Page, startsAt: Date | string) {
  const steps = daysBetween(localDay(new Date()), localDay(new Date(startsAt)));
  expect(steps, "the picker cannot go before today").toBeGreaterThanOrEqual(0);
  const next = page.getByRole("button", { name: "Next day" });
  for (let i = 0; i < steps; i++) await next.click();
}

/** Select a booking in the day list by guest name (the list is on screen after `goToDayOf`). */
export async function openBooking(page: Page, name: string): Promise<Locator> {
  await page.getByRole("button", { name: new RegExp(`^Open booking of ${name} at `) }).click();
  const panel = page.getByTestId("detail-panel");
  await expect(panel.getByRole("heading", { name })).toBeVisible();
  return panel;
}

/** Click the label that wraps a radio of a dialog (the radios are visually hidden). */
export function radioLabel(scope: Locator, name: string | RegExp): Locator {
  return scope.locator("label").filter({ has: scope.page().getByRole("radio", { name }) });
}

// ---- second browser ---------------------------------------------------------------------------------------

/** A page in its own context (no cookies of the first one), at the project's viewport. */
export async function freshPage(
  browser: Browser,
  baseURL: string | undefined,
  viewport: ViewportSize | null,
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL, viewport });
  return { page: await context.newPage(), close: () => context.close() };
}
