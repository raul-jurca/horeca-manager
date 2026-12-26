import type { SupabaseClient } from "@supabase/supabase-js";
import type { Page } from "@playwright/test";
import { anonClient } from "../queue-support";
import { openManageSession, clientFor, type StaffTenant } from "./staff";
import { setWeek, type HourRow } from "./manage-menu";

/**
 * Support of the guest request e2e (spec 008 AC 2, 4-16). Every test builds a restaurant of its own (`run-<id>`: area
 * "Main room", table R1; the trigger gave R1 a table code). Orders, hours and the waiter's take are made through the same
 * definer functions the app uses, signed in as the tenant's staff; the guest side is the real page.
 */

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error || res.data === null)
    throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}

/** The code of the tenant's table R1, as its manager reads it (`manage_table_codes`, behind the manage session). */
export async function tableCode(
  t: StaffTenant,
): Promise<{ token: string; manager: SupabaseClient }> {
  const manager = await clientFor(t.user.manager!);
  await openManageSession(manager, t.id);
  const rows = must(await manager.rpc("manage_table_codes", { p_tenant_id: t.id }), "codes") as {
    table_id: string;
    token: string;
  }[];
  const row = rows.find((r) => r.table_id === t.tableId);
  if (!row) throw new Error("no code for the table");
  return { token: row.token, manager };
}

export const guestUrl = (t: Pick<StaffTenant, "slug">, token: string) => `/r/${t.slug}/t/${token}`;

/** Open an order on R1 as the waiter (a seated table: it can ask for the bill, and is served after closing time). */
export async function seatTable(
  t: StaffTenant,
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
  return { orderId: order.id, waiter };
}

/** The table's requests as the guest page's own anon read sees them (effective state, no names). */
export async function liveRequests(t: Pick<StaffTenant, "slug">, token: string) {
  const res = await anonClient().rpc("guest_request_status", { p_slug: t.slug, p_token: token });
  if (res.error) throw new Error(`guest_request_status: ${res.error.message}`);
  const row = (res.data as { requests: { id: string; kind: string; status: string }[] }[])[0]!;
  return row.requests;
}

/** The waiter takes the table's open request of `kind` (what the inbox's "I'll take it" does). */
export async function waiterTakes(
  t: StaffTenant,
  token: string,
  kind: "call" | "bill" | "extras",
): Promise<void> {
  const waiter = await clientFor(t.user.waiter!);
  const req = (await liveRequests(t, token)).find((r) => r.kind === kind && r.status === "open");
  if (!req) throw new Error(`no open ${kind} request`);
  must(
    await waiter.rpc("requests_take", { p_tenant_id: t.id, p_request_id: req.id }),
    "requests_take",
  );
}

/** Opening hours that exclude the present hour in Europe/Bucharest: every day, one hour, 12 hours from now. */
export async function closeNow(manager: SupabaseClient, t: StaffTenant): Promise<void> {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hour12: false,
      timeZone: "Europe/Bucharest",
    }).format(new Date()),
  );
  const opens = (hour + 12) % 24;
  const closes = (opens + 1) % 24;
  const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;
  const rows: HourRow[] = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    opens_at: hh(opens),
    closes_at: hh(closes),
  }));
  await setWeek(manager, t, rows);
}

/** Make the page poll now instead of waiting for the 10 second timer (the page listens for window focus). */
export async function pollNow(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

/** 22 base64url characters that are (all but surely) no table's code. */
export const UNKNOWN_CODE = "Zz9_Zz9_Zz9_Zz9_Zz9_Zz";
