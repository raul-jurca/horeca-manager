import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import { PASSWORD } from "./helpers";

// CI exports these; locally they come from apps/web/.env.local (loadEnvFile never overrides).
const envFile = resolve(import.meta.dirname, "../apps/web/.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const TENANT_ID = {
  bistro: "10000000-0000-0000-0000-000000000001",
  "barul-vechi": "10000000-0000-0000-0000-000000000002",
} as const;
export type Slug = keyof typeof TENANT_ID;

// Bill specs (003c2) get their own tables E2E-BL1..BL6 in the Bistro "E2E" area, because E2E-1..4 and the
// stool are already owned by pos-orders and pos-map and files of the `pos` project run in parallel.
const BISTRO_E2E_AREA = "a0000000-0000-0000-0001-000000000003";
export const BILL_TABLES = Array.from({ length: 6 }, (_, i) => ({
  id: `d0000000-0000-0000-0001-0000000000${40 + i + 1}`,
  label: `E2E-BL${i + 1}`,
}));
/** Bill table 1..6 (Bistro). */
export const billTable = (n: number) => BILL_TABLES[n - 1]!;

/** The "E2E" area tables of the seed. Each test owns one of them. */
export const E2E_TABLES = {
  // Barul Vechi ids start at 013. The first four are the squares; the last is the stool E2E-S1 (amendment 3).
  bistro: [1, 2, 3, 4, 5].map((n) => `d0000000-0000-0000-0001-0000000000${10 + n}`),
  "barul-vechi": [3, 4, 5, 6, 7].map((n) => `d0000000-0000-0000-0002-0000000000${10 + n}`),
} as const;
export const bistroTable = (n: 1 | 2 | 3 | 4) => E2E_TABLES.bistro[n - 1]!;
export const barulTable = (n: 1 | 2 | 3 | 4) => E2E_TABLES["barul-vechi"][n - 1]!;
/** The stool `E2E-S1` of the "E2E" area. */
export const E2E_STOOL = {
  bistro: E2E_TABLES.bistro[4]!,
  "barul-vechi": E2E_TABLES["barul-vechi"][4]!,
} as const;

/** Two available menu items per tenant, from the seed (never Papanasi, which is sold out). */
export const ITEMS = {
  bistro: {
    a: { id: "e0000000-0000-0000-0001-000000000004", name: "Ciorbă de legume" },
    b: { id: "e0000000-0000-0000-0001-000000000008", name: "Mici cu muștar" },
  },
  "barul-vechi": {
    a: { id: "e0000000-0000-0000-0002-000000000009", name: "Supă de găluște" },
    b: { id: "e0000000-0000-0000-0002-000000000002", name: "Zacuscă cu pâine prăjită" },
  },
} as const;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see apps/web/.env.local and the CI env export)`);
  return v;
}

/** Throws unless the Supabase URL points at this machine. The cleanup deletes rows. */
export function localSupabaseUrl(): string {
  const url = env("NEXT_PUBLIC_SUPABASE_URL");
  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`Refusing to run POS e2e cleanup against a non-local Supabase (${host})`);
  }
  return url;
}

function serviceClient(): SupabaseClient {
  return createClient(localSupabaseUrl(), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Delete payments, then order_lines, then orders on the given tables (service role, local only). */
export async function cleanTables(tableIds: readonly string[]): Promise<void> {
  const db = serviceClient();
  const orders = await db
    .from("orders")
    .select("id")
    .in("table_id", [...tableIds]);
  if (orders.error) throw new Error(`cleanup: ${orders.error.message}`);
  const ids = orders.data.map((o) => o.id as string);
  if (ids.length === 0) return;
  // payment_lines (003c) reference payments and order lines: they go first.
  const pays = await db.from("payments").select("id").in("order_id", ids);
  if (pays.error) throw new Error(`cleanup: ${pays.error.message}`);
  if (pays.data.length > 0) {
    const res = await db
      .from("payment_lines")
      .delete()
      .in(
        "payment_id",
        pays.data.map((p) => p.id as string),
      );
    if (res.error) throw new Error(`cleanup payment_lines: ${res.error.message}`);
  }
  for (const table of ["payments", "order_lines", "orders"] as const) {
    const col = table === "orders" ? "id" : "order_id";
    const res = await db.from(table).delete().in(col, ids);
    if (res.error) throw new Error(`cleanup ${table}: ${res.error.message}`);
  }
}

export const cleanAllE2eTables = () =>
  cleanTables([
    ...E2E_TABLES.bistro,
    ...E2E_TABLES["barul-vechi"],
    ...BILL_TABLES.map((t) => t.id),
  ]);

/** Orders on a table, read with the service role (assertions only). */
export async function ordersOn(tableId: string) {
  const res = await serviceClient()
    .from("orders")
    .select("id,status,guest_count")
    .eq("table_id", tableId);
  if (res.error) throw new Error(res.error.message);
  return res.data as { id: string; status: string; guest_count: number }[];
}

/** A supabase-js client signed in as a demo user: setup and "direct attempt" calls with a real role. */
export async function signedIn(email: string): Promise<SupabaseClient> {
  const client = createClient(localSupabaseUrl(), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`sign in ${email}: ${error.message}`);
  return client;
}

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error || res.data === null)
    throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}

/** Open an order on the table and add the items as draft lines, through the real waiter role. */
export async function seedOrder(
  slug: Slug,
  tableId: string,
  items: { id: string; quantity?: number }[],
  { send = false }: { send?: boolean } = {},
) {
  const waiter = await signedIn(`waiter@${slug}.demo`);
  const p_tenant_id = TENANT_ID[slug];
  let order = must(
    await waiter.rpc("pos_open_order", { p_tenant_id, p_table_id: tableId, p_guest_count: 2 }),
    "open",
  ) as { id: string; version: number };
  const lines: { id: string }[] = [];
  for (const item of items) {
    lines.push(
      must(
        await waiter.rpc("pos_add_line", {
          p_tenant_id,
          p_order_id: order.id,
          p_menu_item_id: item.id,
          p_quantity: item.quantity ?? 1,
          p_note: "",
          p_client_key: crypto.randomUUID(),
        }),
        "add line",
      ) as { id: string },
    );
  }
  if (send) {
    // Adding lines bumps the order version, so read the current one.
    const current = must(
      await waiter.from("orders").select("version").eq("id", order.id).single(),
      "read version",
    ) as { version: number };
    order = must(
      await waiter.rpc("pos_send_order", {
        p_tenant_id,
        p_order_id: order.id,
        p_expected_version: current.version,
      }),
      "send",
    ) as { id: string; version: number };
  }
  return { orderId: order.id, lineIds: lines.map((l) => l.id) };
}

/** The kitchen user marks a line with a status, as the kitchen display will (003b). */
export async function kitchenSetLine(slug: Slug, lineId: string, status: "preparing" | "ready") {
  const kitchen = await signedIn(`kitchen@${slug}.demo`);
  must(
    await kitchen.rpc("pos_set_line_status", {
      p_tenant_id: TENANT_ID[slug],
      p_line_id: lineId,
      p_status: status,
    }),
    "kitchen set line status",
  );
}

/** Email login that works for any role; waits until the redirect left the login page. */
export async function login(page: Page, slug: Slug, email: string) {
  await page.goto(`/r/${slug}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/login"));
}

export const orderUrl = (slug: Slug, tableId: string) => `/r/${slug}/pos/tables/${tableId}`;

/** Open the map and switch to the "E2E" area. Waits for the Realtime channel to be live. */
export async function openE2eMap(page: Page, slug: Slug) {
  await page.goto(`/r/${slug}/pos`);
  await page.getByRole("group", { name: "Areas" }).getByRole("button", { name: "E2E" }).click();
  await expect(page.getByRole("status").getByText("Live")).toBeVisible();
}

/** A table tile on the map, by label (the accessible name starts with it). */
export const tile = (page: Page, label: string) =>
  page.getByRole("button", { name: new RegExp(`^${label}\\b`) });

/** An item tile on the order screen (the name starts with the item name; line buttons do not). */
export const menuTile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(\\s|$)`) });

/** The row of an order line, by item name. */
export const lineRow = (page: Page, name: string) =>
  page.getByRole("list", { name: "Order lines" }).getByRole("listitem").filter({ hasText: name });

// ---- Station display specs (003b) -------------------------------------------------------------
// pos-orders and pos-map already own E2E-1..4 and the stool of both tenants, and files of the
// `pos` project can run in parallel workers. The station specs therefore get their own tables
// (E2E-ST1..ST8) in the Barul Vechi "E2E" area, upserted by the spec itself (service role, local only).

const BARUL_E2E_AREA = "a0000000-0000-0000-0002-000000000003";
export const STATION_TABLES = Array.from({ length: 10 }, (_, i) => ({
  id: `d0000000-0000-0000-0002-0000000000${40 + i + 1}`,
  label: `E2E-ST${i + 1}`,
}));
/** Station table 1..10 (Barul Vechi). 1..8 belong to pos-station, 9 and 10 to pos-kitchen-role. */
export const stationTable = (n: number) => STATION_TABLES[n - 1]!;

/** Create the station tables when missing, and (by default) clear the orders of tables 1..8. */
export async function ensureStationTables({
  clean = true,
}: { clean?: boolean } = {}): Promise<void> {
  const db = serviceClient();
  const res = await db.from("dining_tables").upsert(
    STATION_TABLES.map((t, i) => ({
      id: t.id,
      tenant_id: TENANT_ID["barul-vechi"],
      area_id: BARUL_E2E_AREA,
      label: t.label,
      seats: 4,
      shape: "square",
      width: 1,
      height: 1,
      pos_x: i,
      pos_y: 2,
    })),
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (res.error) throw new Error(`station tables: ${res.error.message}`);
  // Only the pos-station tables: another spec owns the rest and may be mid-test. `clean: false` for that spec.
  if (clean) await cleanTables(STATION_TABLES.slice(0, 8).map((t) => t.id));
}

/** Drinks of the Barul Vechi menu (the bar station), from the seed. */
export const BAR_ITEMS = {
  beer: { id: "e0000000-0000-0000-0002-000000000023", name: "Bere artizanală 0.5L" },
  coffee: { id: "e0000000-0000-0000-0002-000000000025", name: "Cafea la ibric" },
} as const;

/** Pretend the order was sent `minutes` ago (service role, local only). Assertions on "Late". */
export async function backdateSent(orderId: string, minutes: number): Promise<void> {
  const sentAt = new Date(Date.now() - minutes * 60_000).toISOString();
  const res = await serviceClient()
    .from("order_lines")
    .update({ sent_at: sentAt })
    .eq("order_id", orderId)
    .not("sent_at", "is", null);
  if (res.error) throw new Error(`backdate: ${res.error.message}`);
}

/** The order number (amendment 1), read with the service role. */
export async function orderNumber(orderId: string): Promise<number> {
  const res = await serviceClient().from("orders").select("number").eq("id", orderId).single();
  if (res.error) throw new Error(res.error.message);
  return res.data.number as number;
}

/** Open an order on the table as the given demo user, without lines. Returns its id. */
export async function openOrderAs(email: string, slug: Slug, tableId: string): Promise<string> {
  const user = await signedIn(email);
  const order = must(
    await user.rpc("pos_open_order", {
      p_tenant_id: TENANT_ID[slug],
      p_table_id: tableId,
      p_guest_count: 2,
    }),
    "open",
  ) as { id: string };
  return order.id;
}

/** Create the bill tables when missing, and clear their orders (service role, local only). */
export async function ensureBillTables(): Promise<void> {
  const db = serviceClient();
  const res = await db.from("dining_tables").upsert(
    BILL_TABLES.map((t, i) => ({
      id: t.id,
      tenant_id: TENANT_ID.bistro,
      area_id: BISTRO_E2E_AREA,
      label: t.label,
      seats: 4,
      shape: "square",
      width: 1,
      height: 1,
      pos_x: i,
      pos_y: 2,
    })),
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (res.error) throw new Error(`bill tables: ${res.error.message}`);
  await cleanTables(BILL_TABLES.map((t) => t.id));
}

// The loading-states spec (014 AC 24) writes orders on tables of its own in the Bistro "E2E" area, so it never touches a
// table another spec owns. It needs one per Playwright project (desktop and tablet run side by side) and one per
// `--repeat-each` copy (copies run in parallel workers): 2 projects x 4 copies.
export const LOADING_TABLES = Array.from({ length: 8 }, (_, i) => i + 1).map((n) => ({
  id: `d0000000-0000-0000-0001-0000000000${60 + n}`,
  label: `E2E-LD${n}`,
}));

/**
 * Create the loading-states tables when missing (service role, local only). It does not clear orders: copies of the
 * spec run side by side, each on its own table, so each clears only its own with `cleanTables`.
 */
export async function ensureLoadingTables(): Promise<void> {
  const db = serviceClient();
  const res = await db.from("dining_tables").upsert(
    LOADING_TABLES.map((t, i) => ({
      id: t.id,
      tenant_id: TENANT_ID.bistro,
      area_id: BISTRO_E2E_AREA,
      label: t.label,
      seats: 4,
      shape: "square",
      width: 1,
      height: 1,
      pos_x: i,
      pos_y: 3,
    })),
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (res.error) throw new Error(`loading tables: ${res.error.message}`);
}

// The offline-orders spec (spec 007 AC 34, 35) writes orders on tables of its own in the Bistro "E2E" area. Four tests
// run in two projects (desktop and tablet) side by side: 4 x 2 tables, none shared with another spec.
export const OFFLINE_TABLES = Array.from({ length: 8 }, (_, i) => i + 1).map((n) => ({
  id: `d0000000-0000-0000-0001-0000000000${70 + n}`,
  label: `E2E-OF${n}`,
}));

/** Create the offline-orders tables when missing (service role, local only). Orders are cleared per test. */
export async function ensureOfflineTables(): Promise<void> {
  const db = serviceClient();
  const res = await db.from("dining_tables").upsert(
    OFFLINE_TABLES.map((t, i) => ({
      id: t.id,
      tenant_id: TENANT_ID.bistro,
      area_id: BISTRO_E2E_AREA,
      label: t.label,
      seats: 4,
      shape: "square",
      width: 1,
      height: 1,
      pos_x: i,
      pos_y: 4,
    })),
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (res.error) throw new Error(`offline tables: ${res.error.message}`);
}

/** The lines of every order on a table, read with the service role (assertions only). */
export async function linesOn(tableId: string) {
  const db = serviceClient();
  const orders = await db.from("orders").select("id").eq("table_id", tableId);
  if (orders.error) throw new Error(orders.error.message);
  if (orders.data.length === 0) return [];
  const res = await db
    .from("order_lines")
    .select("id,order_id,menu_item_id,name,quantity,status,send_batch,client_key")
    .in(
      "order_id",
      orders.data.map((o) => o.id as string),
    );
  if (res.error) throw new Error(res.error.message);
  return res.data as {
    id: string;
    order_id: string;
    menu_item_id: string;
    name: string;
    quantity: number;
    status: string;
    send_batch: number | null;
    client_key: string;
  }[];
}

/** Kitchen prepares and readies a line, then a waiter serves it: the order can then be closed. */
export async function serveLines(slug: Slug, lineIds: string[]): Promise<void> {
  const waiter = await signedIn(`waiter@${slug}.demo`);
  for (const id of lineIds) {
    await kitchenSetLine(slug, id, "preparing");
    await kitchenSetLine(slug, id, "ready");
    must(
      await waiter.rpc("pos_set_line_status", {
        p_tenant_id: TENANT_ID[slug],
        p_line_id: id,
        p_status: "served",
      }),
      "serve",
    );
  }
}

/** Add one line to an open order and send it, as another device would (real role). */
export async function sendMoreAs(
  email: string,
  slug: Slug,
  orderId: string,
  item: { id: string },
  quantity = 1,
): Promise<string> {
  const user = await signedIn(email);
  const p_tenant_id = TENANT_ID[slug];
  const line = must(
    await user.rpc("pos_add_line", {
      p_tenant_id,
      p_order_id: orderId,
      p_menu_item_id: item.id,
      p_quantity: quantity,
      p_note: "",
      p_client_key: crypto.randomUUID(),
    }),
    "add line",
  ) as { id: string };
  const current = must(
    await user.from("orders").select("version").eq("id", orderId).single(),
    "read version",
  ) as { version: number };
  must(
    await user.rpc("pos_send_order", {
      p_tenant_id,
      p_order_id: orderId,
      p_expected_version: current.version,
    }),
    "send",
  );
  return line.id;
}

/** Set a menu item's `available` flag (service role, local only). Used to restore it in `finally`. */
export async function setItemAvailable(itemId: string, available: boolean): Promise<void> {
  const res = await serviceClient().from("menu_items").update({ available }).eq("id", itemId);
  if (res.error) throw new Error(`menu item: ${res.error.message}`);
}

// ---- Plans (013) ----------------------------------------------------------------------------------
export const PLAN_CODES = ["menu", "service", "full"] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

/** Put the demo tenant (bistro) on a plan directly (service role, local only), bypassing the 5 s switch limit. */
export async function setBistroPlan(plan: PlanCode): Promise<void> {
  const res = await serviceClient()
    .from("tenants")
    .update({ plan_code: plan })
    .eq("id", TENANT_ID.bistro);
  if (res.error) throw new Error(`set plan: ${res.error.message}`);
}

/** The current plan of the demo tenant (assertions only). */
export async function bistroPlan(): Promise<PlanCode> {
  const res = await serviceClient()
    .from("tenants")
    .select("plan_code")
    .eq("id", TENANT_ID.bistro)
    .single();
  if (res.error) throw new Error(res.error.message);
  return res.data.plan_code as PlanCode;
}

/**
 * The sample floor of the demo tenant (spec 013 AC 6): the open orders on S2, S4, T2 and B3 with
 * their lines (status, quantity) and payments. Read-only; the guard spec compares it with the seed.
 */
export async function sampleFloor() {
  const db = serviceClient();
  const tables = must(
    await db
      .from("dining_tables")
      .select("id,label")
      .eq("tenant_id", TENANT_ID.bistro)
      .in("label", ["S2", "S4", "T2", "B3"]),
    "sample tables",
  ) as { id: string; label: string }[];
  const label = new Map(tables.map((t) => [t.id, t.label]));
  const orders = must(
    await db
      .from("orders")
      .select("id,table_id,status,guest_count,bill_requested_at")
      .eq("tenant_id", TENANT_ID.bistro)
      .eq("status", "open") // the closed, paid orders of the stats seed (006d) sit on other tables and on S2 too
      .in("table_id", [...label.keys()]),
    "sample orders",
  ) as {
    id: string;
    table_id: string;
    status: string;
    guest_count: number;
    bill_requested_at: string | null;
  }[];
  const ids = orders.map((o) => o.id);
  const lines = must(
    await db.from("order_lines").select("order_id,name,quantity,status").in("order_id", ids),
    "sample lines",
  ) as { order_id: string; name: string; quantity: number; status: string }[];
  const payments = must(
    await db.from("payments").select("order_id,amount_minor,kind").in("order_id", ids),
    "sample payments",
  ) as { order_id: string; amount_minor: number; kind: string }[];
  return orders
    .map((o) => ({
      table: label.get(o.table_id)!,
      status: o.status,
      guests: o.guest_count,
      billRequested: o.bill_requested_at !== null,
      lines: lines
        .filter((l) => l.order_id === o.id)
        .map((l) => `${l.name} x${l.quantity} ${l.status}`)
        .sort(),
      payments: payments
        .filter((p) => p.order_id === o.id)
        .map((p) => `${p.kind} ${p.amount_minor}`),
    }))
    .sort((a, b) => a.table.localeCompare(b.table));
}

/** Where the baseline of the sample floor is kept between the setup project and the guard project. */
export const SAMPLE_FLOOR_SNAPSHOT = join(
  tmpdir(),
  `horeca-e2e-sample-floor-${process.env.E2E_PORT ?? "3000"}.json`,
);

/** Names of the lines of an order (service role, assertions only). */
export async function orderLines(orderId: string): Promise<string[]> {
  const res = await serviceClient().from("order_lines").select("name").eq("order_id", orderId);
  if (res.error) throw new Error(res.error.message);
  return res.data.map((l) => l.name as string).sort();
}
