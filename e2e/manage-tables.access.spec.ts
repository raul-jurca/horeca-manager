import { expect } from "@playwright/test";
import { test } from "./support/test";
import { MANAGE_UNLOCK_TITLE, expectStatus, subdomain } from "./helpers";
import { Cleanup } from "./support/invites";
import {
  ageManageToken,
  clientFor,
  loginAndUnlock,
  loginPos,
  refusal,
  refusalNoSession,
} from "./support/staff";
import {
  ALL,
  addElementDirect,
  addTableDirect,
  areaRows,
  dragCells,
  elementRows,
  isTouch,
  mainAreaId,
  notice,
  openEditor,
  ownerClient,
  panel,
  posCell,
  posMapUrl,
  posTile,
  selectTable,
  tableByLabel,
  tableRows,
  tableTile,
  tablesUrl,
} from "./support/manage-tables";
import { tenantWith } from "./support/manage-menu";

// Spec 006 AC 14-20, the negative cases: who may use the editor (owner and manager only), the plan feature
// `tables_admin`, the manage session (MG017, "Close now", idle expiry, leaving /manage), tenant isolation by path,
// subdomain and function, and the revoked direct grants. Plus the live map (Realtime `:tables`).
test.describe.configure({ timeout: 60_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

/** Every writer of the editor, with arguments that would succeed for an owner who passed the gate. */
function writers(t: { id: string }, row: { id: string; area_id: string; updated_at: string }) {
  return [
    [
      "manage_upsert_area",
      {
        p_tenant_id: t.id,
        p_area_id: null,
        p_version: null,
        p_name: "Hacked",
        p_grid_width: 8,
        p_grid_height: 6,
      },
    ],
    ["manage_move_area", { p_tenant_id: t.id, p_area_id: row.area_id, p_to_index: 0 }],
    ["manage_delete_area", { p_tenant_id: t.id, p_area_id: row.area_id }],
    [
      "manage_upsert_table",
      {
        p_tenant_id: t.id,
        p_table_id: null,
        p_version: null,
        p_area_id: row.area_id,
        p_label: "Hacked",
        p_seats: 2,
        p_shape: "square",
        p_width: 2,
        p_height: 2,
        p_pos_x: 6,
        p_pos_y: 3,
      },
    ],
    [
      "manage_move_table",
      {
        p_tenant_id: t.id,
        p_table_id: row.id,
        p_version: row.updated_at,
        p_pos_x: 6,
        p_pos_y: 3,
        p_area_id: null,
      },
    ],
    ["manage_delete_table", { p_tenant_id: t.id, p_table_id: row.id }],
    [
      "manage_upsert_map_element",
      {
        p_tenant_id: t.id,
        p_element_id: null,
        p_version: null,
        p_area_id: row.area_id,
        p_kind: "wall",
        p_label: null,
        p_width: 2,
        p_height: 1,
        p_pos_x: 6,
        p_pos_y: 3,
      },
    ],
  ] as const;
}

test.describe("who may use the table editor", () => {
  test("a waiter, a host and a kitchen member get 403 and no data; the writers refuse them with 42501", async ({
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const before = (await tableByLabel(t, "R1"))!;
    for (const who of ["waiter", "host", "kitchen"]) {
      const ctx = await browser.newContext({ baseURL });
      const page = await ctx.newPage();
      await loginPos(page, t, who);
      await expectStatus(page, tablesUrl(t), 403);
      await expect(page.getByRole("heading", { name: MANAGE_UNLOCK_TITLE })).toHaveCount(0);
      await expect(page.getByTestId("editor-canvas")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Add table" })).toHaveCount(0);
      await expect(page.getByText("R1")).toHaveCount(0);
      // By subdomain the session is not shared: the login comes first.
      await page.goto(`${subdomain(t.slug)}/manage/tables`);
      await expect(page).toHaveURL(new RegExp(`${subdomain(t.slug)}/login`));

      const client = await clientFor(t.user[who]!);
      for (const [fn, args] of writers(t, before)) {
        expect(await refusal(client, fn, { ...args }), `${who} ${fn}`).toMatchObject({
          code: "42501",
        });
      }
      await ctx.close();
    }
    // Nothing changed.
    expect(await tableRows(t)).toEqual([before]);
    expect((await areaRows(t)).length).toBe(1);
  });

  test("signed out: the editor redirects to the login", async ({ request }) => {
    const res = await request.get(`/r/barul-vechi/manage/tables`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toMatch(/\/r\/barul-vechi\/login\?next=/);
  });

  test("a manager uses the editor like an owner", async ({ page, hasTouch }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t, "manager");
    await dragCells(page, tableTile(page, "R1"), 2, 1, isTouch(hasTouch));
    await expect.poll(async () => (await tableByLabel(t, "R1"))!.pos_x).toBe(3);
    await page.getByRole("button", { name: "Add table" }).click();
    await expect(notice(page, "Done. Added table T1.")).toBeVisible();
  });

  test("every direct write on areas, tables and map elements is revoked, for an owner too", async () => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    const el = await addElementDirect(owner, t, {
      areaId: area,
      kind: "wall",
      x: 6,
      y: 0,
      width: 1,
      height: 3,
    });
    for (const [who, client] of [
      ["owner", owner],
      ["waiter", await clientFor(t.user.waiter!)],
    ] as const) {
      for (const table of ["dining_tables", "areas", "map_elements"] as const) {
        const ins = await client.from(table).insert({ tenant_id: t.id } as never);
        expect(ins.error?.code, `${who} insert ${table}`).toBe("42501");
        const upd = await client
          .from(table)
          .update({ updated_at: new Date().toISOString() } as never)
          .eq("tenant_id", t.id);
        expect(upd.error?.code, `${who} update ${table}`).toBe("42501");
        const del = await client.from(table).delete().eq("tenant_id", t.id);
        expect(del.error?.code, `${who} delete ${table}`).toBe("42501");
      }
    }
    expect((await elementRows(t)).map((e) => e.id)).toEqual([el]);
    expect((await tableRows(t)).length).toBe(1);
  });
});

test.describe("the plan", () => {
  test("on the Menu plan the page says 'Not in your plan' and the writers answer PL001", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "menu", ALL);
    const owner = await ownerClient(t);
    await loginAndUnlock(page, t, "owner");
    await page.goto(tablesUrl(t));
    await expect(page.getByRole("heading", { name: "Not in your plan" })).toBeVisible();
    await expect(page.getByTestId("editor-canvas")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add table" })).toHaveCount(0);

    const row = (await tableByLabel(t, "R1"))!;
    for (const [fn, args] of writers(t, row)) {
      expect(await refusal(owner, fn, { ...args }), fn).toMatchObject({ code: "PL001" });
    }
    expect(await tableRows(t)).toEqual([row]);
  });
});

test.describe("another restaurant", () => {
  test("an owner of A cannot open or change B's floor plan, by path, subdomain or function", async ({
    page,
  }) => {
    const a = await tenantWith(cleanup, "full", ALL);
    const b = await tenantWith(cleanup, "full", ALL);
    const ownerA = await ownerClient(a);
    const rowB = (await tableByLabel(b, "R1"))!;
    const rowA = (await tableByLabel(a, "R1"))!;

    await loginAndUnlock(page, a, "owner");
    // Their own page works.
    await page.goto(tablesUrl(a));
    await expect(tableTile(page, "R1")).toBeVisible();
    await expectStatus(page, tablesUrl(b), 403);
    await expect(page.getByTestId("editor-canvas")).toHaveCount(0);
    await page.goto(`${subdomain(b.slug)}/manage/tables`);
    await expect(page).toHaveURL(new RegExp(`${subdomain(b.slug)}/login`));

    // Functions: B's tenant id is refused (42501), A's tenant id with B's table id is "not found" (MG010).
    for (const [fn, args] of writers(b, rowB)) {
      expect(await refusal(ownerA, fn, { ...args }), `B ${fn}`).toMatchObject({ code: "42501" });
    }
    expect(
      await refusal(ownerA, "manage_move_table", {
        p_tenant_id: a.id,
        p_table_id: rowB.id,
        p_version: rowB.updated_at,
        p_pos_x: 6,
        p_pos_y: 3,
        p_area_id: null,
      }),
    ).toMatchObject({ code: "MG010" });
    expect(
      await refusal(ownerA, "manage_delete_table", { p_tenant_id: a.id, p_table_id: rowB.id }),
    ).toMatchObject({ code: "MG010" });
    // B's table into A's area (and A's table into B's area) is refused too.
    expect(
      await refusal(ownerA, "manage_move_table", {
        p_tenant_id: a.id,
        p_table_id: rowA.id,
        p_version: rowA.updated_at,
        p_pos_x: 6,
        p_pos_y: 3,
        p_area_id: rowB.area_id,
      }),
    ).toMatchObject({ code: expect.stringMatching(/^(22023|MG010)$/) });
    // Reads: A's owner sees none of B's rows.
    const seen = await ownerA.from("dining_tables").select("id,tenant_id");
    expect(seen.data?.every((r) => r.tenant_id === a.id)).toBe(true);
    expect(await tableByLabel(b, "R1")).toEqual(rowB);
    expect(await tableByLabel(a, "R1")).toEqual(rowA);
  });
});

test.describe("the manage session", () => {
  test("without one, every writer answers MG017 (reauth_required)", async () => {
    const t = await tenantWith(cleanup, "full", ALL);
    // A fresh sign-in has no manage session; the helper that opens it is not called.
    const owner = await clientFor(t.user.owner!);
    const row = (await tableByLabel(t, "R1"))!;
    for (const [fn, args] of writers(t, row)) {
      expect(await refusalNoSession(owner, fn, { ...args }), fn).toMatchObject({ code: "MG017" });
    }
    expect(await tableRows(t)).toEqual([row]);
  });

  test("after 'Close now' in another tab, a drag and an add on the page that was open are refused", async ({
    page,
    context,
    hasTouch,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    const other = await context.newPage();
    await other.goto(`/r/${t.slug}/manage`);
    await other.getByRole("button", { name: "Close now" }).click();
    await expect(other.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();

    await dragCells(page, tableTile(page, "R1"), 3, 1, isTouch(hasTouch));
    await expect(
      notice(page, "Admin locked. Reload the page and type your password."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Add table" }).click();
    await expect(
      notice(page, "Admin locked. Reload the page and type your password."),
    ).toBeVisible();
    expect(await tableRows(t)).toHaveLength(1);
    expect(await tableByLabel(t, "R1")).toMatchObject({ pos_x: 1, pos_y: 1 });

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
    await expect(page.getByTestId("editor-canvas")).toHaveCount(0);
  });

  test("after the idle time the page's save is refused and a reload asks for the password", async ({
    page,
    context,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    await ageManageToken(context, baseURL!, { idleMs: 11 * 60_000 });
    await selectTable(page, "R1");
    await panel(page).getByLabel("Seats").fill("6");
    await panel(page).getByRole("button", { name: "Save changes" }).click();
    await expect(
      notice(page, "Admin locked. Reload the page and type your password."),
    ).toBeVisible();
    expect(await tableByLabel(t, "R1")).toMatchObject({ seats: 4 });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
  });

  test("leaving /manage for the POS revokes it: the editor asks for the password again", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    await page.goto(`/r/${t.slug}/pos`);
    await page.goto(tablesUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
    await expect(page.getByTestId("editor-canvas")).toHaveCount(0);
    await loginAndUnlock(page, t, "owner");
    await page.goto(tablesUrl(t));
    await expect(tableTile(page, "R1")).toBeVisible();
  });
});

test.describe("the live map", () => {
  test("an open POS map follows the editor: a drag, a new table and a delete show without a reload", async ({
    page,
    browser,
    baseURL,
    hasTouch,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    await addTableDirect(owner, t, { areaId: await mainAreaId(t), label: "R2", x: 7, y: 3 });

    const ctx = await browser.newContext({ baseURL });
    const pos = await ctx.newPage();
    await loginPos(pos, t, "waiter");
    await pos.goto(posMapUrl(t));
    await expect(posTile(pos, "R1")).toBeVisible();
    await expect(pos.getByRole("status").getByText("Live")).toBeVisible();
    // Mark the document: a reload would lose this.
    await pos.evaluate("window.__mark = 1");
    const start = await posCell(pos, "R1");
    const r2 = await posCell(pos, "R2");

    await openEditor(page, t);
    // 1. Move R1 three cells right: its tile on the POS map moves by three units.
    await dragCells(page, tableTile(page, "R1"), 3, 0, isTouch(hasTouch));
    await expect(async () => {
      const now = await posCell(pos, "R1");
      const unit = start.w / 2;
      expect(Math.round((now.x - start.x) / unit)).toBe(3);
      expect(Math.round((now.y - start.y) / unit)).toBe(0);
      // R2 did not move.
      const same = await posCell(pos, "R2");
      expect(Math.abs(same.x - r2.x)).toBeLessThan(1);
    }).toPass();

    // 2. A new table appears.
    await page.getByRole("button", { name: "Add table" }).click();
    await expect(notice(page, "Done. Added table T1.")).toBeVisible();
    await expect(posTile(pos, "T1")).toBeVisible();

    // 3. A table deleted in the editor leaves the map.
    await selectTable(page, "T1");
    await panel(page).getByRole("button", { name: "Delete T1" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(notice(page, "Done. Deleted T1.")).toBeVisible();
    await expect(posTile(pos, "T1")).toHaveCount(0);

    expect(await pos.evaluate("window.__mark")).toBe(1);
    await ctx.close();
  });

  test("two editors: a change made in one shows in the other without a reload", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const ctx = await browser.newContext({ baseURL });
    const second = await ctx.newPage();
    await openEditor(page, t);
    await openEditor(second, t, "manager");
    await page.getByRole("button", { name: "Add table" }).click();
    await expect(notice(page, "Done. Added table T1.")).toBeVisible();
    await expect(tableTile(second, "T1")).toBeVisible();
    await ctx.close();
  });
});
