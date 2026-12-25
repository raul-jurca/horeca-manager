import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, type Locator, type Page } from "@playwright/test";
import { serviceDb } from "./invites";
import { clientFor, openManageSession, type MemberSeed, type StaffTenant } from "./staff";
import { openManagePage } from "./manage-menu";
import { firstFreeSlot } from "../reservations-support";
import { anonClient } from "../queue-support";

/**
 * Support of the table editor e2e (spec 006 AC 14-20, plan C4). Every test builds a restaurant of its own
 * (`run-<id>`, `e2e_staff_tenant`: area "Main room" 10 x 6 and table R1, 4 seats, 2 x 2 at column 2 row 2), so the
 * files run in parallel on desktop and tablet. Everything that is not the subject of a test is seeded through the
 * same definer functions the editor calls (signed in as the owner, after `openManageSession`).
 */

export const ALL: MemberSeed[] = [
  { key: "owner", role: "owner", name: "Olga Owner" },
  { key: "manager", role: "manager", name: "Mara Manager" },
  { key: "waiter", role: "waiter", name: "Wanda Waiter" },
  { key: "host", role: "host", name: "Hanna Host" },
  { key: "kitchen", role: "kitchen", name: "Kim Kitchen" },
];

export const tablesUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/manage/tables`;
export const posMapUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/pos`;

/**
 * Sign in as the owner (or `key`), pass the password gate and open the editor. Returns once React has hydrated the
 * page: the server markup is drawn for a default width, and the canvas measures its real one only on the client, so a
 * drag computed from the server markup would be off by the difference.
 */
export async function openEditor(page: Page, t: StaffTenant, key = "owner") {
  await openManagePage(page, t, key, tablesUrl(t), "Tables");
  await untilHydrated(page.getByRole("button", { name: "Add area" }));
}

/** Wait until React attached itself to the element (its DOM node carries a `__reactFiber$...` key). */
export async function untilHydrated(el: Locator): Promise<void> {
  const handle = await el.elementHandle();
  if (!handle) throw new Error("no element to wait for");
  await el
    .page()
    .waitForFunction(
      (node) => Object.keys(node as object).some((k) => k.startsWith("__reactFiber")),
      handle,
    );
}

// ---------------------------------------------------------------------------------------------- database seed

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error || res.data === null)
    throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}
const row = <T>(d: T | T[]): T => (Array.isArray(d) ? d[0]! : d);

export type TableRow = {
  id: string;
  area_id: string;
  label: string;
  seats: number;
  shape: string;
  width: number;
  height: number;
  pos_x: number;
  pos_y: number;
  archived_at: string | null;
  updated_at: string;
};

/** The tenant's tables as the database holds them (archived ones too), by label. */
export async function tableRows(t: Pick<StaffTenant, "id">): Promise<TableRow[]> {
  return must(
    await serviceDb().from("dining_tables").select("*").eq("tenant_id", t.id).order("label"),
    "read tables",
  ) as TableRow[];
}
export async function tableByLabel(
  t: Pick<StaffTenant, "id">,
  label: string,
  opts: { archived?: boolean } = {},
): Promise<TableRow | undefined> {
  return (await tableRows(t)).find(
    (r) => r.label === label && (r.archived_at !== null) === (opts.archived ?? false),
  );
}
export async function areaRows(t: Pick<StaffTenant, "id">) {
  return must(
    await serviceDb().from("areas").select("*").eq("tenant_id", t.id).order("sort_order"),
    "read areas",
  ) as { id: string; name: string; grid_width: number; grid_height: number; updated_at: string }[];
}
export async function mainAreaId(t: Pick<StaffTenant, "id">): Promise<string> {
  return (await areaRows(t))[0]!.id;
}
export async function elementRows(t: Pick<StaffTenant, "id">) {
  return must(
    await serviceDb().from("map_elements").select("*").eq("tenant_id", t.id),
    "read elements",
  ) as {
    id: string;
    area_id: string;
    kind: string;
    pos_x: number;
    pos_y: number;
    width: number;
    height: number;
    updated_at: string;
  }[];
}

/** An owner client that already has the manage session of `t` (the definers need it, MG017 otherwise). */
export async function ownerClient(t: StaffTenant): Promise<SupabaseClient> {
  return openManageSession(await clientFor(t.user.owner!), t.id);
}

export async function addAreaDirect(
  owner: SupabaseClient,
  t: StaffTenant,
  name: string,
  w = 10,
  h = 6,
): Promise<string> {
  await openManageSession(owner, t.id);
  const r = must(
    await owner.rpc("manage_upsert_area", {
      p_tenant_id: t.id,
      p_area_id: null,
      p_version: null,
      p_name: name,
      p_grid_width: w,
      p_grid_height: h,
    }),
    `area ${name}`,
  );
  return row(r as { id: string }).id;
}

export type NewTable = {
  areaId: string;
  label: string;
  seats?: number;
  shape?: "square" | "rectangle" | "stool";
  width?: number;
  height?: number;
  x: number;
  y: number;
};
export async function addTableDirect(
  owner: SupabaseClient,
  t: StaffTenant,
  n: NewTable,
): Promise<string> {
  await openManageSession(owner, t.id);
  const shape = n.shape ?? "square";
  const r = must(
    await owner.rpc("manage_upsert_table", {
      p_tenant_id: t.id,
      p_table_id: null,
      p_version: null,
      p_area_id: n.areaId,
      p_label: n.label,
      p_seats: n.seats ?? 2,
      p_shape: shape,
      p_width: n.width ?? (shape === "stool" ? 1 : 2),
      p_height: n.height ?? (shape === "stool" ? 1 : 2),
      p_pos_x: n.x,
      p_pos_y: n.y,
    }),
    `table ${n.label}`,
  );
  return row(r as { id: string }).id;
}

export async function addElementDirect(
  owner: SupabaseClient,
  t: StaffTenant,
  e: {
    areaId: string;
    kind: "bar" | "wall" | "entrance";
    x: number;
    y: number;
    width: number;
    height: number;
    label?: string;
  },
): Promise<string> {
  await openManageSession(owner, t.id);
  const r = must(
    await owner.rpc("manage_upsert_map_element", {
      p_tenant_id: t.id,
      p_element_id: null,
      p_version: null,
      p_area_id: e.areaId,
      p_kind: e.kind,
      p_label: e.label ?? null,
      p_width: e.width,
      p_height: e.height,
      p_pos_x: e.x,
      p_pos_y: e.y,
    }),
    `element ${e.kind}`,
  );
  return row(r as { id: string }).id;
}

/** Move a table the way the editor's drag does (a second editor, a script): bumps its version. */
export async function moveTableDirect(
  owner: SupabaseClient,
  t: StaffTenant,
  tableId: string,
  x: number,
  y: number,
): Promise<void> {
  await openManageSession(owner, t.id);
  const cur = (await tableRows(t)).find((r) => r.id === tableId)!;
  must(
    await owner.rpc("manage_move_table", {
      p_tenant_id: t.id,
      p_table_id: tableId,
      p_version: cur.updated_at,
      p_pos_x: x,
      p_pos_y: y,
      p_area_id: null,
    }),
    "move table",
  );
}

// ---------------------------------------------------------------------------------------------- holders

/** A waiter opens an order on a table. Returns the order id (and the waiter, to close or cancel it). */
export async function openOrderOn(t: StaffTenant, tableId: string) {
  const waiter = await clientFor(t.user.waiter!);
  const order = must(
    await waiter.rpc("pos_open_order", {
      p_tenant_id: t.id,
      p_table_id: tableId,
      p_guest_count: 2,
    }),
    "open order",
  ) as { id: string; version: number };
  return { orderId: order.id, waiter };
}

/** Opening hours every day, a booking time tomorrow or later, as the host books it onto `tableId`. */
export async function bookOn(
  t: StaffTenant,
  tableId: string,
  party: number,
  name = "E2E Res Guest",
): Promise<{ id: string; startsAt: string; day: string }> {
  const slot = await firstFreeSlot(t.slug, party, 1);
  const host = await clientFor(t.user.host!);
  const res = must(
    await host.rpc("reservation_create", {
      p_tenant_id: t.id,
      p_starts_at: slot.startsAt,
      p_party: party,
      p_name: name,
      p_phone: "+40721000555",
      p_email: null,
      p_channel: "phone",
      p_note: null,
      p_table_id: tableId,
    }),
    "book",
  ) as { reservation?: { id: string }; id?: string };
  const id = res.reservation?.id ?? res.id;
  if (!id) throw new Error(`book: unexpected answer ${JSON.stringify(res)}`);
  return { id, startsAt: slot.startsAt, day: slot.day };
}

/** A queue group of `party` waits (host), then is called to / seated at `tableId` by the host (no order is opened). */
export async function queueGuest(
  t: StaffTenant,
  tableId: string,
  mode: "called" | "seated",
  party = 2,
  name = "Quentin Queue",
): Promise<string> {
  const host = await clientFor(t.user.host!);
  const added = must(
    await host.rpc("queue_add_walk_in", {
      p_tenant_id: t.id,
      p_name: name,
      p_party: party,
      p_phone: null,
      p_area_id: null,
    }),
    "walk-in",
  ) as { entry?: { id: string }; id?: string };
  const id = added.entry?.id ?? added.id;
  if (!id) throw new Error(`walk-in: unexpected answer ${JSON.stringify(added)}`);
  if (mode === "called") {
    must(
      await host.rpc("queue_call", { p_tenant_id: t.id, p_entry_id: id, p_table_id: tableId }),
      "call",
    );
  } else {
    must(
      await host.rpc("queue_seat", { p_tenant_id: t.id, p_entry_id: id, p_table_id: tableId }),
      "seat",
    );
  }
  return id;
}

// ---------------------------------------------------------------------------------------------- the editor page

export const canvas = (page: Page) => page.getByTestId("editor-canvas");
/** The tile of a table on the canvas, by label (the list below the canvas has buttons with the same names). */
export const tableTile = (page: Page, label: string): Locator =>
  page.locator(`[data-testid="editor-table"][aria-label^="Table ${label},"]`);
export const elementTile = (page: Page, kind: "bar" | "wall" | "entrance"): Locator =>
  page.locator(`[data-testid="editor-element"][data-kind="${kind}"]`);
export const panel = (page: Page) => page.getByRole("complementary", { name: "Selected" });
export const dialog = (page: Page) => page.getByRole("dialog");
/** The area tab buttons (name is "<area> <count>"). */
export const areaTab = (page: Page, name: string) =>
  page.getByRole("group", { name: "Area", exact: true }).getByRole("button", {
    name: new RegExp(`^${name} \\d+$`),
  });
/**
 * A result line, anywhere on the page (the page line, the panel line or a dialog line). A success is a polite
 * `status` and an error an `alert` (the `Notice` component), so it matches either.
 */
export const notice = (page: Page, text: string | RegExp) =>
  page.getByRole("status").or(page.getByRole("alert")).filter({ hasText: text });

/** "Table R1, 4 seats, square, column 2, row 2" -> the cell (0-based). */
export async function cellOf(tile: Locator): Promise<{ x: number; y: number }> {
  const name = (await tile.getAttribute("aria-label")) ?? "";
  const m = /column (\d+), row (\d+)$/.exec(name);
  if (!m) throw new Error(`no position in "${name}"`);
  return { x: Number(m[1]) - 1, y: Number(m[2]) - 1 };
}

export async function unitOf(page: Page): Promise<number> {
  return Number(await canvas(page).getAttribute("data-unit"));
}

/** Select a table (a plain tap or click). */
export async function selectTable(page: Page, label: string) {
  await tableTile(page, label).click();
  await expect(panel(page).getByRole("heading", { name: `Table ${label}` })).toBeVisible();
}

// ---------------------------------------------------------------------------------------------- pointer drags

export type DragHow = "mouse" | "touch";

/**
 * Press on the centre of `tile`, move by (dx, dy) pixels in steps, run `beforeDrop` (a change made by someone else,
 * say), then release. "touch" sends real touch events through the DevTools protocol (the pointer events carry
 * `pointerType: "touch"`), so the item's `touch-action: none` is what keeps the browser from panning.
 */
export async function dragBy(
  page: Page,
  tile: Locator,
  dx: number,
  dy: number,
  how: DragHow,
  beforeDrop?: () => Promise<void>,
): Promise<void> {
  await tile.scrollIntoViewIfNeeded();
  const box = await tile.boundingBox();
  if (!box) throw new Error("tile has no box");
  const sx = box.x + box.width / 2;
  const sy = box.y + box.height / 2;
  const steps = 8;
  if (how === "mouse") {
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++)
      await page.mouse.move(sx + (dx * i) / steps, sy + (dy * i) / steps);
    if (beforeDrop) await beforeDrop();
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: sx, y: sy }],
    });
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: sx + (dx * i) / steps, y: sy + (dy * i) / steps }],
      });
    }
    if (beforeDrop) await beforeDrop();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** Drag by whole or fractional cells; the editor snaps to the nearest cell. */
export async function dragCells(
  page: Page,
  tile: Locator,
  cx: number,
  cy: number,
  how: DragHow,
  beforeDrop?: () => Promise<void>,
) {
  const unit = await unitOf(page);
  await dragBy(page, tile, cx * unit, cy * unit, how, beforeDrop);
}

/** Whether the project is the tablet one (touch). */
export const isTouch = (hasTouch: boolean): DragHow => (hasTouch ? "touch" : "mouse");

// ---------------------------------------------------------------------------------------------- the POS map

/** A table tile on the POS map, by label. */
export const posTile = (page: Page, label: string) =>
  page.getByRole("button", { name: new RegExp(`^${label}\\b`) });

export async function posCell(
  page: Page,
  label: string,
): Promise<{ x: number; y: number; w: number }> {
  const b = await posTile(page, label).boundingBox();
  if (!b) throw new Error(`no POS tile ${label}`);
  return { x: b.x, y: b.y, w: b.width };
}

/** Whether `reservation_availability` (anonymous, like the guest page) shows a bookable time on `day` for a party. */
export async function bookableOn(slug: string, day: string, party: number): Promise<boolean> {
  const res = await anonClient().rpc("reservation_availability", {
    p_slug: slug,
    p_day: day,
    p_party: party,
  });
  if (res.error) throw new Error(`availability: ${res.error.message}`);
  return (res.data as { available: boolean }[]).some((r) => r.available);
}
