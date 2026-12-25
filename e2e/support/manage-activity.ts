import type { SupabaseClient } from "@supabase/supabase-js";
import type { Locator, Page } from "@playwright/test";
import { clientFor, type MemberSeed, type StaffTenant } from "./staff";
import { stockMenu, type FixtureItem, type Menu } from "./manage-stats";
import { tableRows } from "./manage-tables";
import { firstFreeSlot } from "../reservations-support";

/**
 * Support of the activity-log e2e (spec 006 amendment 1, plan 006f F4). The log is written by database triggers, so
 * the fixture does real work through the same `pos_*` and `manage_*` definers the app calls, as the people who would
 * do it (waiter, kitchen, owner). Nothing is written to `tenant_activity` directly: it cannot be.
 */

export const ALL_ROLES: MemberSeed[] = [
  { key: "owner", role: "owner", name: "Olga Owner" },
  { key: "manager", role: "manager", name: "Mara Manager" },
  { key: "waiter", role: "waiter", name: "Wanda Waiter" },
  { key: "host", role: "host", name: "Hana Host" },
  { key: "kitchen", role: "kitchen", name: "Kai Kitchen" },
];

export function must<T>(
  res: { data: T | null; error: { message: string } | null },
  what: string,
): T {
  if (res.error || res.data === null)
    throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}

async function orderVersion(c: SupabaseClient, orderId: string): Promise<number> {
  const res = await c.from("orders").select("version").eq("id", orderId).single();
  return must(res, "version").version as number;
}

export type Floor = {
  menu: Menu;
  orderId: string;
  /** The first (and only) order's number. */
  number: number;
  paymentIds: string[];
  voidedLineId: string;
};

/**
 * One order on the tenant's table R1, start to finish, each step by the person who does it:
 * the waiter opens (2 guests), adds soup x2 and steak x1 and a cake x3 (draft), changes the guests, removes nothing,
 * sends; the kitchen sets the soup preparing, then ready; the waiter bumps the kitchen ticket; the owner voids the
 * cake; the waiter pays 70,00 with a 9,00 tip, the owner voids that payment, the waiter pays again 70,00 with a
 * 5,00 tip and closes.
 * Soup 15,00 x2 + steak 40,00 = 70,00.
 */
export async function runOrder(t: StaffTenant, menu?: Menu): Promise<Floor> {
  const m = menu ?? (await stockMenu(t));
  const waiter = await clientFor(t.user.waiter!);
  const owner = await clientFor(t.user.owner!);
  const kitchen = await clientFor(t.user.kitchen!);
  const open = must(
    await waiter.rpc("pos_open_order", {
      p_tenant_id: t.id,
      p_table_id: t.tableId,
      p_guest_count: 2,
    }),
    "open",
  ) as { id: string; number: number };
  const orderId = open.id;
  const add = async (item: FixtureItem, qty: number) =>
    must(
      await waiter.rpc("pos_add_line", {
        p_tenant_id: t.id,
        p_order_id: orderId,
        p_menu_item_id: item.id,
        p_quantity: qty,
        p_note: "",
        p_client_key: crypto.randomUUID(),
      }),
      `add ${item.name}`,
    ) as { id: string };
  const soup = await add(m.soup, 2);
  const steak = await add(m.steak, 1);
  const cake = await add(m.cake, 3);
  must(
    await waiter.rpc("pos_set_guest_count", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_guest_count: 3,
      p_expected_version: await orderVersion(waiter, orderId),
    }),
    "guests",
  );
  must(
    await waiter.rpc("pos_send_order", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_expected_version: await orderVersion(waiter, orderId),
    }),
    "send",
  );
  must(
    await owner.rpc("pos_void_line", {
      p_tenant_id: t.id,
      p_line_id: cake.id,
      p_reason: "guest changed their mind",
    }),
    "void line",
  );
  for (const line of [soup, steak]) {
    for (const status of ["preparing", "ready"]) {
      must(
        await kitchen.rpc("pos_set_line_status", {
          p_tenant_id: t.id,
          p_line_id: line.id,
          p_status: status,
        }),
        `${status}`,
      );
    }
  }
  must(
    await waiter.rpc("pos_bump_ticket", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_send_batch: 1,
      p_station: "kitchen",
    }),
    "bump",
  );
  for (const line of [soup, steak]) {
    must(
      await waiter.rpc("pos_set_line_status", {
        p_tenant_id: t.id,
        p_line_id: line.id,
        p_status: "served",
      }),
      "serve",
    );
  }
  const pay = async (tip: number) =>
    must(
      await waiter.rpc("pos_record_payment", {
        p_tenant_id: t.id,
        p_order_id: orderId,
        p_kind: "amount",
        p_method: "card",
        p_tip_minor: tip,
        p_client_key: crypto.randomUUID(),
        p_lines: null,
        p_split_seq: null,
        p_split_part: null,
        p_amount_minor: 7000,
      }),
      "pay",
    ) as { id: string };
  const first = await pay(900);
  must(
    await owner.rpc("pos_void_payment", {
      p_tenant_id: t.id,
      p_payment_id: first.id,
      p_reason: "wrong card",
    }),
    "void payment",
  );
  const second = await pay(500);
  must(
    await waiter.rpc("pos_close_order", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_expected_version: await orderVersion(waiter, orderId),
    }),
    "close",
  );
  const numberRes = await owner.from("orders").select("number").eq("id", orderId).single();
  const number = must(numberRes, "number").number as number;
  return { menu: m, orderId, number, paymentIds: [first.id, second.id], voidedLineId: cake.id };
}

/** The waiter opens an order on `tableId` with one line, and leaves it open. */
export async function openSimple(
  t: StaffTenant,
  tableId: string,
  item: FixtureItem,
  qty = 1,
): Promise<{ orderId: string; number: number; waiter: SupabaseClient }> {
  const waiter = await clientFor(t.user.waiter!);
  const o = must(
    await waiter.rpc("pos_open_order", {
      p_tenant_id: t.id,
      p_table_id: tableId,
      p_guest_count: 1,
    }),
    "open",
  ) as { id: string; number: number };
  must(
    await waiter.rpc("pos_add_line", {
      p_tenant_id: t.id,
      p_order_id: o.id,
      p_menu_item_id: item.id,
      p_quantity: qty,
      p_note: "",
      p_client_key: crypto.randomUUID(),
    }),
    "add",
  );
  return { orderId: o.id, number: o.number, waiter };
}

/** Rename a table with the editor's own definer (as the owner, session opened by the caller). */
export async function renameTable(
  owner: SupabaseClient,
  t: StaffTenant,
  tableId: string,
  label: string,
): Promise<void> {
  const cur = (await tableRows(t)).find((r) => r.id === tableId)!;
  must(
    await owner.rpc("manage_upsert_table", {
      p_tenant_id: t.id,
      p_table_id: tableId,
      p_version: cur.updated_at,
      p_area_id: cur.area_id,
      p_label: label,
      p_seats: cur.seats,
      p_shape: cur.shape,
      p_width: cur.width,
      p_height: cur.height,
      p_pos_x: cur.pos_x,
      p_pos_y: cur.pos_y,
    }),
    "rename table",
  );
}

// ------------------------------------------------------------------ the page

export const activityUrl = (t: Pick<StaffTenant, "slug">, qs = "") =>
  `/r/${t.slug}/manage/activity${qs ? `?${qs}` : ""}`;
export const timelineUrl = (t: Pick<StaffTenant, "slug">, orderId: string) =>
  `/r/${t.slug}/manage/activity/orders/${orderId}`;

/** The entries of the page (list items under the "Activity entries" region), in page order. */
export const entries = (page: Page): Locator =>
  page.getByRole("region", { name: "Activity entries" }).getByRole("listitem");

/** One entry by a piece of its text. */
export const entry = (page: Page, text: string | RegExp): Locator =>
  entries(page).filter({ hasText: text });

// ------------------------------------------------------------------ bookings and queue

/** The guest a booking and a queue entry are made for: neither name nor phone may ever reach the log page. */
export const GUEST = {
  booking: { name: "Zelda Quillfeather", phone: "+40721000555", digits: "721000555" },
  queue: { name: "Quentin Marrowbone", phone: "+40722000777", digits: "722000777" },
} as const;

/** The host books `party` onto `tableId` (the tenant needs opening hours: `setWeek`). Returns the booking id. */
export async function bookGuest(t: StaffTenant, tableId: string, party = 2): Promise<string> {
  const slot = await firstFreeSlot(t.slug, party, 1);
  const host = await clientFor(t.user.host!);
  const res = must(
    await host.rpc("reservation_create", {
      p_tenant_id: t.id,
      p_starts_at: slot.startsAt,
      p_party: party,
      p_name: GUEST.booking.name,
      p_phone: GUEST.booking.phone,
      p_email: null,
      p_channel: "phone",
      p_note: null,
      p_table_id: tableId,
    }),
    "book",
  ) as { reservation?: { id: string }; id?: string };
  const id = res.reservation?.id ?? res.id;
  if (!id) throw new Error(`book: unexpected answer ${JSON.stringify(res)}`);
  return id;
}

/** The waiter marks the booking arrived: the table is seated and an order is opened. Returns that order's id. */
export async function arrive(t: StaffTenant, bookingId: string, tableId: string): Promise<string> {
  const waiter = await clientFor(t.user.waiter!);
  must(await waiter.rpc("reservation_arrived", { p_tenant_id: t.id, p_id: bookingId }), "arrived");
  return openOrderOf(t, tableId);
}

/** The host adds a walk-in group, calls it to `tableId`; the waiter seats it there (an order is opened). */
export async function queueAndSeat(t: StaffTenant, tableId: string): Promise<string> {
  const host = await clientFor(t.user.host!);
  const waiter = await clientFor(t.user.waiter!);
  const added = must(
    await host.rpc("queue_add_walk_in", {
      p_tenant_id: t.id,
      p_name: GUEST.queue.name,
      p_party: 2,
      p_phone: GUEST.queue.phone,
      p_area_id: null,
    }),
    "walk-in",
  ) as { entry?: { id: string }; id?: string };
  const id = added.entry?.id ?? added.id;
  if (!id) throw new Error(`walk-in: unexpected answer ${JSON.stringify(added)}`);
  must(
    await host.rpc("queue_call", { p_tenant_id: t.id, p_entry_id: id, p_table_id: tableId }),
    "call",
  );
  must(
    await waiter.rpc("queue_seat", { p_tenant_id: t.id, p_entry_id: id, p_table_id: tableId }),
    "seat",
  );
  return openOrderOf(t, tableId);
}

async function openOrderOf(t: StaffTenant, tableId: string): Promise<string> {
  const owner = await clientFor(t.user.owner!);
  const res = await owner
    .from("orders")
    .select("id")
    .eq("tenant_id", t.id)
    .eq("table_id", tableId)
    .eq("status", "open")
    .single();
  return must(res, "the order the seating opened").id as string;
}
