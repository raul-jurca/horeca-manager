import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup } from "./support/invites";
import { clientFor, loginPos, refusal, type StaffTenant } from "./support/staff";
import {
  ALL,
  addAreaDirect,
  addTableDirect,
  areaRows,
  bookOn,
  bookableOn,
  cellOf,
  dialog,
  dragCells,
  isTouch,
  mainAreaId,
  notice,
  openEditor,
  openOrderOn,
  ownerClient,
  panel,
  posMapUrl,
  posTile,
  queueGuest,
  selectTable,
  tableByLabel,
  tableRows,
  tableTile,
} from "./support/manage-tables";
import { WEEK_ALL_DAY, setWeek, tenantWith } from "./support/manage-menu";

// Spec 006 AC 15-17: deleting a table (never used: deleted; with history: archived and out of every picker and map),
// a table in use (open order, future booking, called or seated queue guest) cannot be deleted or moved to another
// area, lowering seats under a booking is refused, moving inside the same area is allowed.
test.describe.configure({ timeout: 60_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

async function withHours(t: StaffTenant) {
  await setWeek(await clientFor(t.user.owner!), t, WEEK_ALL_DAY);
}

async function deleteSelected(page: Page, label: string) {
  await panel(page)
    .getByRole("button", { name: `Delete ${label}` })
    .click();
  await expect(dialog(page).getByRole("heading", { name: `Delete table ${label}?` })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Delete", exact: true }).click();
}

test.describe("delete or archive", () => {
  test("a table that was never used is deleted, and its label is free at once", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    await addTableDirect(owner, t, { areaId: await mainAreaId(t), label: "R2", x: 5, y: 1 });
    await openEditor(page, t);
    await selectTable(page, "R2");
    await deleteSelected(page, "R2");
    await expect(notice(page, "Done. Deleted R2.")).toBeVisible();
    await expect(tableTile(page, "R2")).toHaveCount(0);
    await expect(page.getByText("Tables 1 of 100")).toBeVisible();
    // Gone from the database, not archived.
    expect((await tableRows(t)).map((r) => r.label)).toEqual(["R1"]);
    await addTableDirect(owner, t, { areaId: await mainAreaId(t), label: "R2", x: 5, y: 1 });
    await page.reload();
    await expect(tableTile(page, "R2")).toBeVisible();
  });

  test("a table with order history is archived: gone from the editor, the POS map, booking and the queue's free tables; the closed order keeps its label; the label is free again", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await withHours(t);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    const host = await clientFor(t.user.host!);

    // History: an order on R1, closed.
    const { orderId, waiter } = await openOrderOn(t, t.tableId);
    const cur = await waiter.from("orders").select("version").eq("id", orderId).single();
    const closed = await waiter.rpc("pos_close_order", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_expected_version: (cur.data as { version: number }).version,
    });
    expect(closed.error).toBeNull();
    // R1 is the only table for four, so booking has a time before and none after. (A booking made and cancelled
    // only tells which day to ask about; it is no holder.)
    const slot = await bookOn(t, t.tableId, 2, "E2E Res Probe");
    const cancelled = await host.rpc("reservation_cancel", {
      p_tenant_id: t.id,
      p_id: slot.id,
      p_reason: "test",
    });
    expect(cancelled.error).toBeNull();
    expect(await bookableOn(t.slug, slot.day, 4)).toBe(true);
    const free = await host.rpc("queue_free_tables", { p_tenant_id: t.id, p_party: 2 });
    expect((free.data as { label: string }[]).map((r) => r.label)).toContain("R1");

    // A waiter's POS map open while the table is archived.
    const ctx = await browser.newContext({ baseURL });
    const pos = await ctx.newPage();
    await loginPos(pos, t, "waiter");
    await pos.goto(posMapUrl(t));
    await expect(posTile(pos, "R1")).toBeVisible();
    await expect(pos.getByRole("status").getByText("Live")).toBeVisible();

    await openEditor(page, t);
    await selectTable(page, "R1");
    await deleteSelected(page, "R1");
    await expect(notice(page, "Done. Archived R1 (it has history).")).toBeVisible();
    await expect(tableTile(page, "R1")).toHaveCount(0);
    await expect(page.getByText("Tables 0 of 100")).toBeVisible();
    expect(await tableByLabel(t, "R1")).toBeUndefined();
    expect(await tableByLabel(t, "R1", { archived: true })).toBeDefined();

    // The POS map drops it without a reload.
    await expect(posTile(pos, "R1")).toHaveCount(0);
    // Booking availability: nothing fits four any more.
    expect(await bookableOn(t.slug, slot.day, 4)).toBe(false);
    // The queue's free tables and its refusal.
    const freeAfter = await host.rpc("queue_free_tables", { p_tenant_id: t.id, p_party: 2 });
    expect(freeAfter.error).toBeNull();
    expect(freeAfter.data).toEqual([]);
    // An order cannot be opened on it (POS10, detail archived).
    const open = await waiter.rpc("pos_open_order", {
      p_tenant_id: t.id,
      p_table_id: t.tableId,
      p_guest_count: 2,
    });
    expect(open.error).toMatchObject({ code: "POS10", details: "archived" });

    // The label is free again for a new table.
    const again = await addTableDirect(owner, t, { areaId: area, label: "R1", x: 1, y: 1 });
    expect(again).not.toBe(t.tableId);
    await page.reload();
    await expect(tableTile(page, "R1")).toBeVisible();
    await expect(pos.getByRole("button", { name: /^R1\b/ })).toBeVisible();
    // The closed order still shows its table's label (owner: POS > Orders > Closed today).
    await page.goto(`/r/${t.slug}/pos/orders?tab=closed`);
    await expect(page.getByTestId("closed-order")).toContainText("Table R1 · #1");

    await ctx.close();
  });

  test("a table whose only history is an open order is archived once the order is cancelled", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const { orderId, waiter } = await openOrderOn(t, t.tableId);
    await openEditor(page, t);
    await selectTable(page, "R1");
    await deleteSelected(page, "R1");
    await expect(dialog(page)).toContainText("This table is in use. It has an open order.");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();

    const cur = await waiter.from("orders").select("version").eq("id", orderId).single();
    const res = await waiter.rpc("pos_cancel_order", {
      p_tenant_id: t.id,
      p_order_id: orderId,
      p_expected_version: (cur.data as { version: number }).version,
    });
    expect(res.error).toBeNull();
    await deleteSelected(page, "R1");
    await expect(notice(page, "Done. Archived R1 (it has history).")).toBeVisible();
    expect(await tableByLabel(t, "R1", { archived: true })).toBeDefined();
  });
});

type Holder = {
  name: string;
  kind: "order" | "booking" | "called" | "queue_seated";
  message: string;
};
const HOLDERS: Holder[] = [
  { name: "an open order", kind: "order", message: "It has an open order." },
  { name: "a future booking", kind: "booking", message: "It has a booking that has not ended." },
  {
    name: "a called guest from the queue",
    kind: "called",
    message: "A called guest from the queue is waiting for it.",
  },
  {
    name: "a queue guest seated without an order",
    kind: "queue_seated",
    message: "A guest from the queue is seated at it.",
  },
];

async function hold(t: StaffTenant, kind: Holder["kind"]): Promise<void> {
  if (kind === "order") await openOrderOn(t, t.tableId);
  else if (kind === "booking") await bookOn(t, t.tableId, 2);
  else await queueGuest(t, t.tableId, kind === "called" ? "called" : "seated");
}

test.describe("a table in use", () => {
  for (const h of HOLDERS) {
    test(`with ${h.name}: delete and moving to another area are refused with the holder; moving inside the area is allowed`, async ({
      page,
      hasTouch,
    }) => {
      const t = await tenantWith(cleanup, "full", ALL);
      await withHours(t);
      const owner = await ownerClient(t);
      await addAreaDirect(owner, t, "Patio");
      await hold(t, h.kind);
      await openEditor(page, t);

      // Delete: refused, the dialog names the holder; the table stays.
      await selectTable(page, "R1");
      await deleteSelected(page, "R1");
      await expect(dialog(page)).toContainText(`Not saved. This table is in use. ${h.message}`);
      if (h.kind === "order") {
        await expect(
          dialog(page).getByRole("link", { name: "Open the order in the POS" }),
        ).toHaveAttribute("href", new RegExp(`/r/${t.slug}/pos/tables/${t.tableId}$`));
      }
      await dialog(page).getByRole("button", { name: "Cancel" }).click();
      expect(await tableByLabel(t, "R1")).toMatchObject({ area_id: await mainAreaId(t) });

      // Move to another area: refused with the same holder.
      const p = panel(page);
      await p.getByLabel("Move to area").selectOption({ label: "Patio" });
      await p.getByRole("button", { name: "Move", exact: true }).click();
      await expect(p).toContainText(`Not saved. This table is in use. ${h.message}`);
      expect((await tableByLabel(t, "R1"))!.area_id).toBe(await mainAreaId(t));

      // The same two calls straight at the database: MG006, detail `<holder>:<id>`.
      const row = (await tableByLabel(t, "R1"))!;
      const del = await refusal(owner, "manage_delete_table", {
        p_tenant_id: t.id,
        p_table_id: row.id,
      });
      expect(del).toMatchObject({ code: "MG006" });
      expect(del.details).toMatch(new RegExp(`^${h.kind}:[0-9a-f-]{36}$`));
      const patioRow = (await areaRows(t)).find((a) => a.name === "Patio")!;
      expect(
        await refusal(owner, "manage_move_table", {
          p_tenant_id: t.id,
          p_table_id: row.id,
          p_version: row.updated_at,
          p_pos_x: 0,
          p_pos_y: 0,
          p_area_id: patioRow.id,
        }),
      ).toMatchObject({ code: "MG006" });

      // Inside the same area it moves (a drag, with the mouse or a finger).
      await dragCells(page, tableTile(page, "R1"), 3, 2, isTouch(hasTouch));
      await expect.poll(async () => (await tableByLabel(t, "R1"))!.pos_x).toBe(4);
      expect(await tableByLabel(t, "R1")).toMatchObject({ pos_y: 3 });
      expect(await cellOf(tableTile(page, "R1"))).toEqual({ x: 4, y: 3 });
    });
  }

  test("lowering the seats under a booking's party is refused; down to the party is allowed", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await withHours(t);
    const owner = await ownerClient(t);
    const booking = await bookOn(t, t.tableId, 3);
    await openEditor(page, t);
    await selectTable(page, "R1");
    const p = panel(page);
    await p.getByLabel("Seats").fill("2");
    await p.getByRole("button", { name: "Save changes" }).click();
    await expect(p).toContainText(
      "Not saved. This table is in use. A booking needs more seats than that.",
    );
    expect(await tableByLabel(t, "R1")).toMatchObject({ seats: 4 });

    const row = (await tableByLabel(t, "R1"))!;
    const seats = await refusal(owner, "manage_upsert_table", {
      p_tenant_id: t.id,
      p_table_id: row.id,
      p_version: row.updated_at,
      p_area_id: row.area_id,
      p_label: "R1",
      p_seats: 2,
      p_shape: "square",
      p_width: 2,
      p_height: 2,
      p_pos_x: row.pos_x,
      p_pos_y: row.pos_y,
    });
    expect(seats).toMatchObject({ code: "MG006", details: `seats:${booking.id}` });

    await p.getByLabel("Seats").fill("3");
    await p.getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "Done. Saved R1.")).toBeVisible();
    expect(await tableByLabel(t, "R1")).toMatchObject({ seats: 3 });
  });
});
