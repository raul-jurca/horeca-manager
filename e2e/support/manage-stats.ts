import type { SupabaseClient } from "@supabase/supabase-js";
import type { Locator, Page } from "@playwright/test";
import { serviceDb } from "./invites";
import { clientFor, type StaffTenant } from "./staff";
import { addCategory, addItem } from "./manage-menu";

/**
 * Support of the stats e2e (spec 006d, plan D4). A fixture day is built through the app's own `pos_*` definers
 * (open, add, send, void, serve, pay, close) as the tenant's waiter and owner, exactly as the POS would. Only the
 * closing time is moved afterwards with the service role (local only): `orders.closed_at` is set by `pos_close_order`
 * to `now()`, and a test cannot wait for 01:30 or for yesterday. Nothing else is written around the definers.
 */

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error || res.data === null)
    throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}

// ------------------------------------------------------------------ tenant-local time

export const TZ = "Europe/Bucharest";

/** `YYYY-MM-DD` of an instant in `tz` (en-CA prints ISO order). */
export function ymdIn(tz: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function offsetMs(tz: string, at: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(at))
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** The instant at which the wall clock of `tz` reads `ymd hh:mm` (ISO string). */
export function instantAt(tz: string, ymd: string, hh: number, mm = 0): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = guess - offsetMs(tz, guess);
  return new Date(guess - offsetMs(tz, first)).toISOString();
}

// ------------------------------------------------------------------ the fixture day

export type FixtureItem = { id: string; name: string; price: number };
export type Menu = Record<"soup" | "steak" | "beer" | "cake", FixtureItem>;

/** One category and four items (RON, the tenant's currency), created through the manage definers as the owner. */
export async function stockMenu(t: StaffTenant): Promise<Menu> {
  const owner = await clientFor(t.user.owner!);
  const cat = await addCategory(owner, t, "Fixture");
  const make = async (name: string, price: number): Promise<FixtureItem> => ({
    id: await addItem(owner, t, cat, name, price),
    name,
    price,
  });
  return {
    soup: await make("Fixture soup", 1500),
    steak: await make("Fixture steak", 4000),
    beer: await make("Fixture beer", 1000),
    cake: await make("Fixture cake", 800),
  };
}

export type BillSpec = {
  guests: number;
  lines: { item: FixtureItem; qty: number; voided?: boolean }[];
  /** Payments in order; `voided` records the payment and voids it before the next one. */
  payments: {
    /** `pay the rest` (kind amount): must equal the remaining balance. Ignored when `items` is set. */
    amount: number;
    tip?: number;
    voided?: boolean;
    /** Pay these units of the bill's lines (kind items), by index into `lines`: a part payment. */
    items?: { line: number; qty: number }[];
  }[];
  /** Move the closing time here (a tenant-local day and time). Default: close now. */
  closedAt?: { tz?: string; ymd: string; hh: number; mm?: number };
};

/**
 * One closed, paid bill through the POS definers. The waiter opens, adds, sends and serves; the owner voids lines and
 * payments (only owner and manager may). Returns the order id. The table is free afterwards, so bills run one after
 * another on the tenant's single table.
 */
export async function closeBill(t: StaffTenant, spec: BillSpec): Promise<string> {
  const waiter = await clientFor(t.user.waiter!);
  const owner = await clientFor(t.user.owner!);
  const order = await openOrder(waiter, t, spec.guests);
  const lineIds: { id: string; voided: boolean }[] = [];
  for (const l of spec.lines) {
    const row = must(
      await waiter.rpc("pos_add_line", {
        p_tenant_id: t.id,
        p_order_id: order,
        p_menu_item_id: l.item.id,
        p_quantity: l.qty,
        p_note: "",
        p_client_key: crypto.randomUUID(),
      }),
      "add line",
    ) as { id: string };
    lineIds.push({ id: row.id, voided: l.voided ?? false });
  }
  must(
    await waiter.rpc("pos_send_order", {
      p_tenant_id: t.id,
      p_order_id: order,
      p_expected_version: await versionOf(waiter, order),
    }),
    "send",
  );
  for (const l of lineIds) {
    if (l.voided) {
      must(
        await owner.rpc("pos_void_line", {
          p_tenant_id: t.id,
          p_line_id: l.id,
          p_reason: "fixture void",
        }),
        "void line",
      );
    } else {
      must(
        await waiter.rpc("pos_set_line_status", {
          p_tenant_id: t.id,
          p_line_id: l.id,
          p_status: "served",
        }),
        "serve",
      );
    }
  }
  for (const p of spec.payments) {
    const paid = must(
      await waiter.rpc("pos_record_payment", {
        p_tenant_id: t.id,
        p_order_id: order,
        p_kind: p.items ? "items" : "amount",
        p_method: "card",
        p_tip_minor: p.tip ?? 0,
        p_client_key: crypto.randomUUID(),
        p_lines: p.items
          ? p.items.map((i) => ({ order_line_id: lineIds[i.line]!.id, quantity: i.qty }))
          : null,
        p_split_seq: null,
        p_split_part: null,
        p_amount_minor: p.items ? null : p.amount,
      }),
      "pay",
    ) as { id: string };
    if (p.voided) {
      must(
        await owner.rpc("pos_void_payment", {
          p_tenant_id: t.id,
          p_payment_id: paid.id,
          p_reason: "fixture void",
        }),
        "void payment",
      );
    }
  }
  must(
    await waiter.rpc("pos_close_order", {
      p_tenant_id: t.id,
      p_order_id: order,
      p_expected_version: await versionOf(waiter, order),
    }),
    "close",
  );
  if (spec.closedAt) await moveClosing(order, spec.closedAt);
  return order;
}

/** Open an order on the tenant's table and leave it open. Returns its id. */
export async function openOrder(
  waiter: SupabaseClient,
  t: StaffTenant,
  guests: number,
): Promise<string> {
  const o = must(
    await waiter.rpc("pos_open_order", {
      p_tenant_id: t.id,
      p_table_id: t.tableId,
      p_guest_count: guests,
    }),
    "open order",
  ) as { id: string };
  return o.id;
}

/** A sent, unserved line on an open order: it must never reach the numbers. */
export async function addSentLine(
  t: StaffTenant,
  orderId: string,
  item: FixtureItem,
  qty: number,
): Promise<void> {
  const waiter = await clientFor(t.user.waiter!);
  must(
    await waiter.rpc("pos_add_line", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_menu_item_id: item.id,
      p_quantity: qty,
      p_note: "",
      p_client_key: crypto.randomUUID(),
    }),
    "add line",
  );
  must(
    await waiter.rpc("pos_send_order", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_expected_version: await versionOf(waiter, orderId),
    }),
    "send",
  );
}

async function versionOf(c: SupabaseClient, orderId: string): Promise<number> {
  const res = await c.from("orders").select("version").eq("id", orderId).single();
  return must(res, "version").version as number;
}

/** Set closed_at (and opened_at, 30 minutes earlier) with the service role: the only write outside the definers. */
async function moveClosing(orderId: string, at: NonNullable<BillSpec["closedAt"]>): Promise<void> {
  const closed = instantAt(at.tz ?? TZ, at.ymd, at.hh, at.mm ?? 0);
  const opened = new Date(new Date(closed).getTime() - 30 * 60_000).toISOString();
  const res = await serviceDb()
    .from("orders")
    .update({ opened_at: opened, closed_at: closed })
    .eq("id", orderId);
  if (res.error) throw new Error(`move closing: ${res.error.message}`);
}

/** The tenant's currency (and its symbol) changed with the service role, as the platform admin's change does. */
export async function changeCurrency(t: StaffTenant, code: string, symbol: string): Promise<void> {
  const res = await serviceDb()
    .from("tenants")
    .update({ currency: code, currency_symbol: symbol })
    .eq("id", t.id);
  if (res.error) throw new Error(`currency: ${res.error.message}`);
}

// ------------------------------------------------------------------ the page

export const statsUrl = (t: Pick<StaffTenant, "slug">, qs = "") =>
  `/r/${t.slug}/manage${qs ? `?${qs}` : ""}`;

/** The value `<p>` under a KPI label (the label and value are sibling paragraphs of one card). */
export const kpi = (scope: Locator | Page, label: string): Locator =>
  scope.locator(`xpath=//p[normalize-space()="${label}"]/following-sibling::p[1]`);

/** The block of one currency: the `<section>` that holds the "Amounts in <code>" heading. */
export const currencyBlock = (page: Page, code: string): Locator =>
  page.locator("section").filter({
    has: page.getByRole("heading", { level: 2, name: `Amounts in ${code}`, exact: true }),
  });

/** One row of a chart's table alternative (pass the table), by its row header ("09:00–10:00", "Fri 25 Dec"). */
export const chartRow = (table: Locator, header: string): Locator =>
  table.getByRole("row").filter({ hasText: header });

export const topItems = (scope: Locator | Page): Locator =>
  scope.getByRole("region", { name: "Top 5 items", exact: true }).getByRole("listitem");
