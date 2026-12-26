import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, type Locator, type Page } from "@playwright/test";
import { cleanTables } from "../pos-support";
import { SLUG, STAFF, TABLE, TENANT_ID, anonClient, serviceClient, signIn } from "../queue-support";

// Helpers of the guest-requests e2e (spec 008c). The inbox is exercised on `e2e-queue` (Full plan, open around the
// clock, one user per role, tables Q1 to Q6), which only the queue and requests specs use: they run in the serial
// `queue` projects. Guests have no page yet in this part (008b), so a request is made the way the guest page makes it:
// the service role calls `guest_request_create` with a table's code. The code is read as the restaurant's manager
// (RLS: only owner and manager see `table_codes`).

export { SLUG, STAFF, TABLE };
export const ALL_TABLES = Object.values(TABLE);
export const COLLEAGUE = { manager: "Queue Manager", waiter: "Queue Waiter" } as const;
export const KITCHEN = { slug: "barul-vechi", email: "kitchen@barul-vechi.demo" } as const;
export const SERVICE_PLAN = { slug: "e2e-service", email: "waiter@e2e-service.test" } as const;

const MENU_CATEGORY = "E2E requests";

type Kind = "call" | "bill" | "extras";

async function tokenOf(tableId: string): Promise<string> {
  const manager = await signIn(STAFF.manager);
  const res = await manager.from("table_codes").select("token").eq("table_id", tableId).single();
  if (res.error || !res.data) throw new Error(`table code: ${res.error?.message ?? "none"}`);
  return res.data.token as string;
}

async function create(
  tableId: string,
  kind: Kind,
  opts: { extras?: string[]; payment?: "card" | "cash"; separate?: boolean } = {},
): Promise<string> {
  const res = await serviceClient().rpc("guest_request_create", {
    p_slug: SLUG,
    p_token: await tokenOf(tableId),
    p_kind: kind,
    p_extras: opts.extras ?? [],
    ...(opts.payment ? { p_payment: opts.payment } : {}),
    ...(opts.separate !== undefined ? { p_separate: opts.separate } : {}),
  });
  if (res.error) throw new Error(`guest_request_create ${kind}: ${res.error.message}`);
  const row = (res.data as { request_id: string }[])[0];
  if (!row) throw new Error("guest_request_create returned nothing");
  return row.request_id;
}

export const callWaiter = (tableId: string) => create(tableId, "call");
export const askExtras = (tableId: string, extras: string[]) =>
  create(tableId, "extras", { extras });
export const askBill = (tableId: string, payment: "card" | "cash", separate: boolean) =>
  create(tableId, "bill", { payment, separate });

/**
 * What the guest's phone would read for a table (anon, `guest_request_status`): the requests still live. A request done
 * in the last 10 minutes is also listed, with status `done`, for the "Done at 20:41" line; it is left out here.
 */
export async function guestStatus(tableId: string): Promise<{ kind: string; status: string }[]> {
  const res = await anonClient().rpc("guest_request_status", {
    p_slug: SLUG,
    p_token: await tokenOf(tableId),
  });
  if (res.error) throw new Error(`guest_request_status: ${res.error.message}`);
  return ((res.data as { requests: { kind: string; status: string }[] }[])[0]?.requests ?? [])
    .filter((r) => r.status !== "done")
    .map((r) => ({ kind: r.kind, status: r.status }));
}

// ---- orders -----------------------------------------------------------------------------------------------------

/** One available dish on e2e-queue (it has no menu), made with the service role and removed by `removeMenu`. */
export async function ensureDish(): Promise<string> {
  const db = serviceClient();
  const found = await db
    .from("menu_categories")
    .select("id")
    .eq("tenant_id", TENANT_ID)
    .eq("name", MENU_CATEGORY)
    .maybeSingle();
  let categoryId = found.data?.id as string | undefined;
  if (!categoryId) {
    const cat = await db
      .from("menu_categories")
      .insert({ tenant_id: TENANT_ID, name: MENU_CATEGORY })
      .select("id")
      .single();
    if (cat.error) throw new Error(`menu category: ${cat.error.message}`);
    categoryId = cat.data.id as string;
  }
  const item = await db
    .from("menu_items")
    .select("id")
    .eq("category_id", categoryId)
    .eq("name", "E2E dish")
    .maybeSingle();
  if (item.data) return item.data.id as string;
  const made = await db
    .from("menu_items")
    .insert({
      tenant_id: TENANT_ID,
      category_id: categoryId,
      name: "E2E dish",
      price_minor: 4650,
      currency: "RON",
    })
    .select("id")
    .single();
  if (made.error) throw new Error(`menu item: ${made.error.message}`);
  return made.data.id as string;
}

export async function removeMenu(): Promise<void> {
  const db = serviceClient();
  const cat = await db
    .from("menu_categories")
    .select("id")
    .eq("tenant_id", TENANT_ID)
    .eq("name", MENU_CATEGORY);
  for (const c of cat.data ?? []) {
    await db
      .from("menu_items")
      .delete()
      .eq("category_id", c.id as string);
    await db
      .from("menu_categories")
      .delete()
      .eq("id", c.id as string);
  }
}

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error || res.data === null)
    throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}

/**
 * Open an order on a table as the waiter, with `lines` of the dish. A bill total counts sent lines only, so a table
 * that asks for the bill needs `sent`; `ready` sends the order and marks every line ready.
 */
export async function seedOrder(
  tableId: string,
  opts: { lines?: number; sent?: boolean; ready?: boolean; as?: SupabaseClient } = {},
): Promise<{ orderId: string }> {
  const waiter = opts.as ?? (await signIn(STAFF.waiter));
  const dish = await ensureDish();
  const order = must(
    await waiter.rpc("pos_open_order", {
      p_tenant_id: TENANT_ID,
      p_table_id: tableId,
      p_guest_count: 2,
    }),
    "open order",
  ) as { id: string };
  const lineIds: string[] = [];
  for (let i = 0; i < (opts.lines ?? 1); i++) {
    const line = must(
      await waiter.rpc("pos_add_line", {
        p_tenant_id: TENANT_ID,
        p_order_id: order.id,
        p_menu_item_id: dish,
        p_quantity: 1,
        p_note: "",
        p_client_key: crypto.randomUUID(),
      }),
      "add line",
    ) as { id: string };
    lineIds.push(line.id);
  }
  if (opts.sent || opts.ready) {
    const current = must(
      await waiter.from("orders").select("version").eq("id", order.id).single(),
      "read version",
    ) as { version: number };
    must(
      await waiter.rpc("pos_send_order", {
        p_tenant_id: TENANT_ID,
        p_order_id: order.id,
        p_expected_version: current.version,
      }),
      "send order",
    );
  }
  if (opts.ready) {
    for (const id of lineIds) {
      for (const status of ["preparing", "ready"]) {
        must(
          await waiter.rpc("pos_set_line_status", {
            p_tenant_id: TENANT_ID,
            p_line_id: id,
            p_status: status,
          }),
          `line ${status}`,
        );
      }
    }
  }
  return { orderId: order.id };
}

/** The lines of an order and their status, read as the manager. */
export async function lineStatuses(orderId: string): Promise<string[]> {
  const manager = await signIn(STAFF.manager);
  const res = await manager.from("order_lines").select("status").eq("order_id", orderId);
  if (res.error) throw new Error(`lines: ${res.error.message}`);
  return res.data.map((l) => l.status as string);
}

/** A clean slate: every open or taken request done, every order on the fixture tables gone. */
export async function reset(): Promise<void> {
  const manager = await signIn(STAFF.manager);
  const inbox = await manager.rpc("requests_inbox", { p_tenant_id: TENANT_ID });
  if (inbox.error) throw new Error(`inbox: ${inbox.error.message}`);
  const requests = (inbox.data as { requests: { id: string; version: number }[] }).requests;
  for (const r of requests) {
    const done = await manager.rpc("requests_done", {
      p_tenant_id: TENANT_ID,
      p_request_id: r.id,
      p_expected_version: r.version,
    });
    if (done.error) throw new Error(`done ${r.id}: ${done.error.message}`);
  }
  await cleanTables(ALL_TABLES);
}

// ---- browser ----------------------------------------------------------------------------------------------------

/** `/pos/requests` with the Realtime channels live. */
export async function openInbox(page: Page, path = `/r/${SLUG}/pos/requests`) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: "To resolve" })).toBeVisible();
  await expect(page.getByRole("status").getByText("Live")).toBeVisible();
}

/** The row whose title contains `title`, e.g. "Table Q1 is calling". */
export const rowOf = (page: Page, title: string): Locator =>
  page.getByTestId("request-row").filter({ hasText: title });

export const badge = (page: Page): Locator => page.getByTestId("requests-badge");
