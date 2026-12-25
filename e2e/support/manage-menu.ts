import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  clientFor,
  createStaffTenant,
  loginAndUnlock,
  openManageSession,
  type MemberSeed,
  type StaffTenant,
} from "./staff";
import type { Cleanup } from "./invites";

/**
 * Support of the settings and menu e2e (spec 006b, plan B4). Every test builds a restaurant of its own (`run-<id>`),
 * so the files run in parallel on desktop and tablet. Menu, hours and orders are seeded through the same definer
 * functions the app uses, signed in as the tenant's owner or waiter (the tables have no direct grants), so the
 * seed needs no fixture SQL.
 */

/** Owner, manager, waiter and host: enough for the settings and menu tests. Add `kitchen` where a test needs it. */
export const MEMBERS: MemberSeed[] = [
  { key: "owner", role: "owner", name: "Olga Owner" },
  { key: "manager", role: "manager", name: "Mara Manager" },
  { key: "waiter", role: "waiter", name: "Wanda Waiter" },
];

export async function tenantWith(
  cleanup: Cleanup,
  plan: "menu" | "service" | "full" = "full",
  members: MemberSeed[] = MEMBERS,
): Promise<StaffTenant> {
  return createStaffTenant(cleanup, plan, members);
}

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error || res.data === null)
    throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}

export async function addCategory(
  c: SupabaseClient,
  t: StaffTenant,
  name: string,
  station: "kitchen" | "bar" = "kitchen",
): Promise<string> {
  await openManageSession(c, t.id);
  const row = must(
    await c.rpc("manage_upsert_category", {
      p_tenant_id: t.id,
      p_category_id: null,
      p_name: name,
      p_station: station,
    }),
    `category ${name}`,
  ) as { id: string };
  return row.id;
}

export async function addItem(
  c: SupabaseClient,
  t: StaffTenant,
  categoryId: string,
  name: string,
  priceMinor: number,
  extra: { description?: string; available?: boolean; featured?: boolean } = {},
): Promise<string> {
  await openManageSession(c, t.id);
  const row = must(
    await c.rpc("manage_upsert_item", {
      p_tenant_id: t.id,
      p_item_id: null,
      p_category_id: categoryId,
      p_name: name,
      p_description: extra.description ?? null,
      p_price_minor: priceMinor,
      p_allergens: [],
      p_dietary: [],
      p_available: extra.available ?? true,
      p_featured: extra.featured ?? false,
    }),
    `item ${name}`,
  ) as { id: string };
  return row.id;
}

export type HourRow = { weekday: number; opens_at: string; closes_at: string };

export async function setWeek(c: SupabaseClient, t: StaffTenant, rows: HourRow[]): Promise<void> {
  await openManageSession(c, t.id);
  const res = await c.rpc("manage_replace_hours", { p_tenant_id: t.id, p_rows: rows });
  if (res.error) throw new Error(`hours: ${res.error.message}`);
}

/** Every day 10:00-22:00. */
export const WEEK_10_22: HourRow[] = Array.from({ length: 7 }, (_, weekday) => ({
  weekday,
  opens_at: "10:00",
  closes_at: "22:00",
}));

/**
 * Open around the clock, every day (two periods: 00:00-12:00 and 12:00-00:00), so the queue
 * accepts walk-ins whatever time the suite runs. Use it where a test adds a queue guest:
 * WEEK_10_22 closes the queue after 22:00 Bucharest time.
 */
export const WEEK_ALL_DAY: HourRow[] = Array.from({ length: 7 }, (_, weekday) => [
  { weekday, opens_at: "00:00", closes_at: "12:00" },
  { weekday, opens_at: "12:00", closes_at: "00:00" },
]).flat();

/** Open an order on the tenant's table as its waiter and add `itemIds` as lines. Returns the order id. */
export async function openOrderWith(
  t: StaffTenant,
  itemIds: string[],
): Promise<{ orderId: string; waiter: SupabaseClient }> {
  const waiter = await clientFor(t.user.waiter!);
  const order = must(
    await waiter.rpc("pos_open_order", {
      p_tenant_id: t.id,
      p_table_id: t.tableId,
      p_guest_count: 2,
    }),
    "open order",
  ) as { id: string };
  for (const id of itemIds) {
    must(
      await waiter.rpc("pos_add_line", {
        p_tenant_id: t.id,
        p_order_id: order.id,
        p_menu_item_id: id,
        p_quantity: 1,
        p_note: "",
        p_client_key: crypto.randomUUID(),
      }),
      "add line",
    );
  }
  return { orderId: order.id, waiter };
}

export async function cancelOrder(
  waiter: SupabaseClient,
  t: StaffTenant,
  orderId: string,
): Promise<void> {
  const cur = must(
    await waiter.from("orders").select("version").eq("id", orderId).single(),
    "read version",
  ) as { version: number };
  must(
    await waiter.rpc("pos_cancel_order", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_expected_version: cur.version,
    }),
    "cancel order",
  );
}

export const settingsUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/manage/settings`;
export const menuAdminUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/manage/menu`;
export const publicUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}`;
export const publicMenuUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/menu`;

/** Sign in, pass the password gate and open a /manage page. */
export async function openManagePage(
  page: Page,
  t: StaffTenant,
  key: string,
  url: string,
  heading: string,
): Promise<void> {
  await loginAndUnlock(page, t, key);
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
}

// ---------------------------------------------------------------- menu admin page

/** The region of the Items list on /manage/menu. */
export const itemsRegion = (page: Page) => page.getByRole("region", { name: "Items", exact: true });
/** One row of the Items list, by item name. */
export const itemRow = (page: Page, name: string): Locator =>
  itemsRegion(page).getByRole("listitem").filter({ hasText: name });
/** The category tabs (the "All" tab first). */
export const tabs = (page: Page) =>
  page.getByRole("group", { name: "Show category", exact: true }).locator("button[aria-pressed]");
export const tab = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name} \\d+$`) });
export const dialog = (page: Page) => page.getByRole("dialog");

/** The tab names, in order, without the count and without "All". */
export async function tabNames(page: Page): Promise<string[]> {
  const all = await tabs(page).allInnerTexts();
  return all.slice(1).map((s) => s.replace(/\s+\d+\s*$/, "").trim());
}
export async function expectTabOrder(page: Page, names: string[]) {
  await expect.poll(() => tabNames(page)).toEqual(names);
}

/** Names of the rows of the Items list, in order. */
export async function itemNames(page: Page): Promise<string[]> {
  const rows = await itemsRegion(page)
    .getByRole("listitem")
    .locator("p.font-semibold")
    .allInnerTexts();
  return rows.map((s) => s.trim());
}

/** The result line (role status) of the menu page with this text. */
export const resultLine = (page: Page, text: string | RegExp) =>
  page.getByRole("status").filter({ hasText: text });

export async function createCategoryUi(page: Page, name: string, station?: "Kitchen" | "Bar") {
  await page.getByRole("button", { name: "New category" }).click();
  const d = dialog(page);
  await d.getByLabel("Category name").fill(name);
  if (station) await d.getByLabel("Prepared at").selectOption({ label: station });
  await d.getByRole("button", { name: "Save", exact: true }).click();
  await expect(d).toBeHidden();
}

/** A `[data-drag-handle]` grip's centre in the viewport. */
export async function centre(loc: Locator): Promise<{ x: number; y: number }> {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error("element has no box");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
