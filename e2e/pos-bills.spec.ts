import { expect, type Browser, type Page } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin } from "./helpers";
import {
  ITEMS,
  TENANT_ID,
  billTable,
  cleanTables,
  ensureBillTables,
  lineRow,
  openE2eMap,
  ordersOn,
  orderUrl,
  seedOrder,
  sendMoreAs,
  serveLines,
  setItemAvailable,
  signedIn,
  tile,
} from "./pos-support";

// Spec 003 AC 21-27, amendment 2 (orders list, variant C), amendment 4 (split, paid items, voids) and
// amendment 5 (tips). Runs in the serial `pos` project. The tests own the tables E2E-BL1..BL6 (reused one after another: the file is serial and each test cleans first) of the
// Bistro "E2E" area (created here), never the sample orders. Setup and "other device" steps go through
// the real roles with supabase-js; the service role only cleans and restores the sold-out flag.
// Prices (seed): Ciorbă de legume 18,00 and Mici cu muștar 32,00.

const slug = "bistro";
const A = ITEMS.bistro.a;
const B = ITEMS.bistro.b;
const WAITER = "waiter@bistro.demo";
const MANAGER = "manager@bistro.demo";
const tenant = TENANT_ID.bistro;

const billUrl = (table: string) => `${orderUrl(slug, table)}/bill`;

/** Amounts are formatted by the tenant ("50,00 lei"); the tests match the number. */
const money = (n: string) => new RegExp(`^${n}(\\s|$)`);

async function newPage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  return context.newPage();
}

/** A payment through the real role. Returns the supabase-js result, so callers can assert on errors. */
async function rpcPay(
  email: string,
  orderId: string,
  args: {
    kind: "amount" | "items" | "equal_part";
    method?: "cash" | "card" | "other";
    tip?: number;
    lines?: { order_line_id: string; quantity: number }[];
    seq?: number;
    part?: number;
    amount?: number;
  },
) {
  const user = await signedIn(email);
  return user.rpc("pos_record_payment", {
    p_tenant_id: tenant,
    p_order_id: orderId,
    p_kind: args.kind,
    p_method: args.method ?? "card",
    p_tip_minor: args.tip ?? 0,
    p_client_key: crypto.randomUUID(),
    p_lines: args.lines ?? null,
    p_split_seq: args.seq ?? null,
    p_split_part: args.part ?? null,
    p_amount_minor: args.amount ?? null,
  });
}

async function orderRow(orderId: string) {
  const res = await (
    await signedIn(WAITER)
  )
    .from("orders")
    .select("version,split_seq")
    .eq("id", orderId)
    .single();
  if (res.error) throw new Error(res.error.message);
  return res.data as { version: number; split_seq: number };
}

test.beforeAll(async () => {
  await ensureBillTables();
});

test.describe("bill: equal split", () => {
  test("3 parts of an odd total, two methods, a tip, Close only at 0, then the table is Free", async ({
    page,
  }) => {
    const table = billTable(1);
    await cleanTables([table.id]);
    const { lineIds } = await seedOrder(slug, table.id, [A, B], { send: true });
    await serveLines(slug, lineIds);

    await demoLogin(page, slug, "waiter");
    await page.goto(billUrl(table.id));
    await expect(page.getByTestId("bill-number")).toContainText("#");
    await expect(page.getByTestId("bill-total")).toHaveText(money("50,00"));
    await expect(page.getByTestId("bill-balance")).toHaveText(money("50,00"));
    const close = page.getByRole("button", { name: "Close order" });
    await expect(close).toBeDisabled();

    await page.getByRole("button", { name: "Equal split", exact: true }).click();
    await page.getByRole("button", { name: "More parts" }).click();
    await page.getByRole("button", { name: "Split equally" }).click();

    // 5000 / 3: the remainder goes to the first parts, and the parts add up.
    const parts = page.getByTestId("split-part");
    await expect(parts).toHaveCount(3);
    await expect(parts.nth(0)).toContainText("16,67");
    await expect(parts.nth(1)).toContainText("16,67");
    await expect(parts.nth(2)).toContainText("16,66");

    // Part 1: cash with a 10% tip (166.7 rounds half-up to 1,67), and the change.
    await page.getByRole("button", { name: "Pay part 1" }).click();
    await page.getByRole("button", { name: "Cash", exact: true }).click();
    await page.getByRole("button", { name: "10%", exact: true }).click();
    await expect(page.getByText("Tip 1,67")).toBeVisible();
    await page.getByLabel("Cash received").fill("20");
    await expect(page.getByRole("status").filter({ hasText: /^Change 1,66/ })).toBeVisible();
    await page.getByRole("button", { name: /^Pay 18,34/ }).click();

    await expect(parts.nth(0)).toContainText("Paid · Cash");
    await expect(page.getByTestId("bill-paid")).toHaveText(money("16,67"));
    await expect(page.getByTestId("bill-balance")).toHaveText(money("33,33"));
    // The tip is not part of the bill, and the other parts did not move.
    await expect(parts.nth(1)).toContainText("16,67");
    await expect(parts.nth(2)).toContainText("16,66");
    await expect(page.getByTestId("bill-payment")).toContainText("Tip 1,67");
    await expect(close).toBeDisabled();

    // Part 2 by card, no tip.
    await page.getByRole("button", { name: "Pay part 2" }).click();
    await page.getByRole("button", { name: "Card", exact: true }).click();
    await page.getByRole("button", { name: /^Pay 16,67/ }).click();
    await expect(parts.nth(1)).toContainText("Paid · Card");
    await expect(page.getByTestId("bill-balance")).toHaveText(money("16,66"));
    await expect(close).toBeDisabled();
    await expect(page.getByText("The balance must be 0.")).toBeVisible();

    // Part 3 as "other": the balance is 0 and Close is enabled.
    await page.getByRole("button", { name: "Pay part 3" }).click();
    await page.getByRole("button", { name: "Other", exact: true }).click();
    await page.getByRole("button", { name: /^Pay 16,66/ }).click();
    await expect(page.getByTestId("bill-balance")).toHaveText(money("0,00"));
    await expect(page.getByTestId("bill-paid")).toHaveText(money("50,00"));
    await expect(close).toBeEnabled();

    await close.click();
    await page.waitForURL(/\/r\/bistro\/pos$/);
    await openE2eMap(page, slug);
    await expect(tile(page, "E2E-BL1")).toContainText("Free");
    expect((await ordersOn(table.id)).map((o) => o.status)).toEqual(["closed"]);
  });
});

test.describe("bill: by item", () => {
  test("units paid show 'n of q paid', Pay the rest settles the line, tips never change the balance", async ({
    page,
  }) => {
    const table = billTable(2);
    await cleanTables([table.id]);
    await seedOrder(slug, table.id, [{ ...A, quantity: 3 }], { send: true });

    await demoLogin(page, slug, "waiter");
    await page.goto(billUrl(table.id));
    await expect(page.getByTestId("bill-total")).toHaveText(money("54,00"));

    await page.getByRole("button", { name: "By item", exact: true }).click();
    await expect(page.getByText("Select the items to pay for.")).toBeVisible();
    const more = page.getByRole("button", { name: `One more ${A.name}` });
    await more.click();
    await more.click();
    await expect(page.getByText("2 units selected")).toBeVisible();

    await page.getByRole("button", { name: "Card", exact: true }).click();
    await page.getByRole("button", { name: "Custom", exact: true }).click();
    await page.getByLabel("Custom").fill("6,00");
    await expect(page.getByText("Tip 6,00")).toBeVisible();
    await page.getByRole("button", { name: /^Pay 42,00/ }).click();

    const line = page.getByTestId("bill-line");
    await expect(line).toContainText("2 of 3 paid");
    // 2 x 18,00 paid; the 6,00 tip is shown apart and the balance is the unpaid unit only.
    await expect(page.getByTestId("bill-paid")).toHaveText(money("36,00"));
    await expect(page.getByTestId("bill-balance")).toHaveText(money("18,00"));
    await expect(page.getByTestId("bill-payment")).toContainText("Tip 6,00");
    await expect(page.getByRole("button", { name: "Close order" })).toBeDisabled();

    // Paid units cannot be picked again: only one unit is left to add.
    await page.getByRole("button", { name: `One more ${A.name}` }).click();
    await expect(page.getByRole("button", { name: `One more ${A.name}` })).toBeDisabled();
    await page.getByRole("button", { name: "Pay the rest", exact: true }).click();
    await page.getByRole("button", { name: "Cash", exact: true }).click();
    await page.getByRole("button", { name: /^Pay 18,00/ }).click();

    // "The rest" is an amount payment: it settles the balance, not the units, so the line keeps its mark.
    await expect(line).toContainText("2 of 3 paid");
    await expect(page.getByTestId("bill-balance")).toHaveText(money("0,00"));
    await expect(page.getByTestId("bill-payment")).toHaveCount(2);
  });
});

test.describe("bill: overpayment and a stale split", () => {
  test("change is cash only, the server refuses overpayment, a stale part and a finished split recover", async ({
    page,
  }) => {
    const table = billTable(3);
    await cleanTables([table.id]);
    const { orderId } = await seedOrder(slug, table.id, [{ ...A, quantity: 2 }, B], { send: true });

    await demoLogin(page, slug, "waiter");
    await page.goto(billUrl(table.id));
    // The test below relies on live updates: wait for the channel first.
    await expect(page.getByRole("status").getByText("Live")).toBeVisible();
    await expect(page.getByTestId("bill-balance")).toHaveText(money("68,00"));

    // Cash: too little is refused, enough shows the change (tip included); card shows none.
    await page.getByRole("button", { name: "Cash", exact: true }).click();
    const received = page.getByLabel("Cash received");
    await received.fill("50");
    await expect(
      page.getByText("The cash received is less than the amount and the tip."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Pay 68,00/ })).toBeDisabled();
    await received.fill("100");
    await expect(page.getByRole("status").filter({ hasText: /^Change 32,00/ })).toBeVisible();
    await page.getByRole("button", { name: "10%", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Change 25,20/ })).toBeVisible();
    await page.getByRole("button", { name: "Card", exact: true }).click();
    await expect(page.getByLabel("Cash received")).toHaveCount(0);
    await expect(page.getByText(/^Change /)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Pay 74,80/ })).toBeEnabled();

    // The server is the last word: above the balance is an overpayment, below it is not "the rest".
    const over = await rpcPay(WAITER, orderId, { kind: "amount", amount: 9_999_99 });
    expect(over.error?.code).toBe("POS04");
    const under = await rpcPay(WAITER, orderId, { kind: "amount", amount: 100 });
    expect(under.error?.code).toBe("POS15");
    await expect(page.getByTestId("bill-balance")).toHaveText(money("68,00"));
    expect(await activePaymentCount(orderId)).toBe(0);

    // Split in 2 (34,00 each) and open part 1.
    await page.getByRole("button", { name: "Equal split", exact: true }).click();
    await page.getByRole("button", { name: "Split equally" }).click();
    const parts = page.getByTestId("split-part");
    await expect(parts.nth(0)).toContainText("34,00");
    await page.getByRole("button", { name: "Pay part 1" }).click();

    // Another device sends a line: the unpaid parts are recomputed live (AC 10): 100,00 / 2.
    const staleSeq = (await orderRow(orderId)).split_seq;
    await sendMoreAs(WAITER, slug, orderId, B);
    await expect(parts.nth(0)).toContainText("50,00");
    await expect(parts.nth(1)).toContainText("50,00");
    // A retry with the amount that was displayed before is refused, never applied.
    const stale = await rpcPay(WAITER, orderId, {
      kind: "equal_part",
      seq: staleSeq,
      part: 1,
      amount: 34_00,
    });
    expect(stale.error?.code).toBe("POS16");
    expect(stale.error?.message).toBe("part_amount_changed");
    expect(await activePaymentCount(orderId)).toBe(0);

    // Pay both parts from this screen (the form of part 1 is still open, with the new amount).
    await page.getByRole("button", { name: /^Pay 50,00/ }).click();
    await expect(parts.nth(0)).toContainText("Paid · Card");
    await page.getByRole("button", { name: "Pay part 2" }).click();
    await page.getByRole("button", { name: /^Pay 50,00/ }).click();
    await expect(page.getByTestId("bill-balance")).toHaveText(money("0,00"));

    // AC 10a: a line sent after the split is finished clears the split; "Pay the rest" settles it.
    await sendMoreAs(WAITER, slug, orderId, B);
    await expect(page.getByText(/^Split finished, 32,00/)).toBeVisible();
    await expect(page.getByTestId("bill-balance")).toHaveText(money("32,00"));
    await page.getByRole("button", { name: "Pay the rest", exact: true }).click();
    await page.getByRole("button", { name: /^Pay 32,00/ }).click();
    await expect(page.getByTestId("bill-balance")).toHaveText(money("0,00"));
    await expect(page.getByTestId("bill-paid")).toHaveText(money("132,00"));
  });
});

test.describe("bill: two devices", () => {
  test("two devices paying the whole balance at once: exactly one wins (AC 23)", async () => {
    const table = billTable(2);
    await cleanTables([table.id]);
    const { orderId } = await seedOrder(slug, table.id, [A], { send: true });
    const results = await Promise.all([
      rpcPay(WAITER, orderId, { kind: "amount", amount: 1800 }),
      rpcPay(MANAGER, orderId, { kind: "amount", amount: 1800 }),
    ]);
    expect(results.filter((r) => r.error === null)).toHaveLength(1);
    const failed = results.find((r) => r.error !== null);
    expect(["POS04", "POS15"]).toContain(failed?.error?.code);
    expect(await activePaymentCount(orderId)).toBe(1);
  });
});

test.describe("bill: stale split in the UI", () => {
  test("a part paid from an out-of-date screen says 'The split changed, refreshed' and shows the new amount", async ({
    page,
  }) => {
    const table = billTable(3);
    await cleanTables([table.id]);
    const { orderId } = await seedOrder(slug, table.id, [{ ...A, quantity: 2 }, B], { send: true });

    // No Realtime on this screen, so it stays out of date until something reloads it.
    await page.routeWebSocket(/realtime/, (ws) => void ws.close());
    await demoLogin(page, slug, "waiter");
    await page.goto(billUrl(table.id));
    await page.getByRole("button", { name: "Equal split", exact: true }).click();
    await page.getByRole("button", { name: "Split equally" }).click();
    const parts = page.getByTestId("split-part");
    await expect(parts.nth(0)).toContainText("34,00");
    await page.getByRole("button", { name: "Pay part 1" }).click();
    const pay = page.getByRole("button", { name: /^Pay 34,00/ });
    await expect(pay).toBeEnabled();

    await sendMoreAs(WAITER, slug, orderId, B);
    await pay.click();

    await expect(page.getByRole("alert").filter({ hasText: "split" })).toContainText(
      "The split changed, refreshed",
    );
    await expect(parts.nth(0)).toContainText("50,00");
    await expect(parts.nth(0)).not.toContainText("Paid");
    await expect(page.getByTestId("bill-paid")).toHaveText(money("0,00"));
    expect(await activePaymentCount(orderId)).toBe(0);
  });
});

async function activePaymentCount(orderId: string): Promise<number> {
  const res = await (
    await signedIn(MANAGER)
  )
    .from("payments")
    .select("id")
    .eq("order_id", orderId)
    .is("voided_at", null);
  if (res.error) throw new Error(res.error.message);
  return res.data.length;
}

test.describe("bill: voids", () => {
  test("a manager voids a payment with a reason; a waiter cannot; a line with paid units cannot be voided", async ({
    page,
    browser,
    baseURL,
  }) => {
    const table = billTable(4);
    await cleanTables([table.id]);
    const { orderId, lineIds } = await seedOrder(slug, table.id, [A, B], { send: true });
    // Line A (18,00) is paid by item, through the real waiter role.
    const paid = await rpcPay(WAITER, orderId, {
      kind: "items",
      lines: [{ order_line_id: lineIds[0]!, quantity: 1 }],
    });
    expect(paid.error).toBeNull();

    // The waiter sees the payment and no void control; a direct call is refused.
    const waiter = await newPage(browser, baseURL);
    await demoLogin(waiter, slug, "waiter");
    await waiter.goto(billUrl(table.id));
    await expect(waiter.getByTestId("bill-payment")).toHaveCount(1);
    await expect(waiter.getByRole("button", { name: "Void payment" })).toHaveCount(0);
    const payment = await (
      await signedIn(WAITER)
    )
      .from("payments")
      .select("id")
      .eq("order_id", orderId)
      .single();
    const direct = await (
      await signedIn(WAITER)
    ).rpc("pos_void_payment", {
      p_tenant_id: tenant,
      p_payment_id: (payment.data as { id: string }).id,
      p_reason: "not allowed",
    });
    expect(direct.error?.code).toBe("42501");
    expect(await activePaymentCount(orderId)).toBe(1);
    await waiter.context().close();

    // The manager cannot void the line while its unit is paid (UI and database).
    await demoLogin(page, slug, "manager");
    await page.goto(orderUrl(slug, table.id));
    await lineRow(page, A.name).getByRole("button", { name: "Void", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Void item" });
    await dialog.getByLabel("Reason (required)").fill("wrong item");
    await dialog.getByRole("button", { name: "Void item" }).click();
    await expect(dialog.getByText(/Void a payment first/)).toBeVisible();
    await dialog.getByRole("button", { name: "Keep item" }).click();
    await expect(lineRow(page, A.name).getByText("Voided", { exact: true })).toHaveCount(0);
    const refused = await (
      await signedIn(MANAGER)
    ).rpc("pos_void_line", {
      p_tenant_id: tenant,
      p_line_id: lineIds[0],
      p_reason: "wrong item",
    });
    expect(refused.error?.code).toBe("POS03");

    // Void the payment: the reason is required, and the amount goes back to the balance.
    await page.goto(billUrl(table.id));
    await expect(page.getByTestId("bill-paid")).toHaveText(money("18,00"));
    await page.getByRole("button", { name: "Void payment" }).click();
    const voidDialog = page.getByRole("dialog", { name: "Void payment" });
    await voidDialog.getByRole("button", { name: "Void payment" }).click();
    // Without a reason nothing is sent: the dialog stays and the payment still counts.
    await expect(voidDialog).toBeVisible();
    expect(await activePaymentCount(orderId)).toBe(1);
    await voidDialog.getByLabel("Reason (required)").fill("charged the wrong guest");
    await voidDialog.getByRole("button", { name: "Void payment" }).click();
    await expect(voidDialog).toBeHidden();

    await expect(page.getByTestId("bill-payment")).toContainText("Voided: charged the wrong guest");
    await expect(page.getByTestId("bill-paid")).toHaveText(money("0,00"));
    await expect(page.getByTestId("bill-balance")).toHaveText(money("50,00"));
    // Its unit is unpaid again.
    await expect(page.getByTestId("bill-line").filter({ hasText: A.name })).not.toContainText(
      "Paid",
    );
    expect(await activePaymentCount(orderId)).toBe(0);
  });
});

test.describe("sold out switch", () => {
  test("a sold-out item shows on the public menu and the flag is restored", async ({
    page,
    browser,
    baseURL,
  }) => {
    const table = billTable(6);
    await cleanTables([table.id]);
    await seedOrder(slug, table.id, [B]);
    // Ciorbă de perișoare: no other spec adds it, so the short sold-out window cannot break them.
    const item = { id: "e0000000-0000-0000-0001-000000000002", name: "Ciorbă de perișoare" };
    await setItemAvailable(item.id, true);

    const guest = await newPage(browser, baseURL);
    const row = guest.getByRole("listitem").filter({ hasText: item.name });
    try {
      await guest.goto("/r/bistro/menu");
      await expect(row).toBeVisible();
      await expect(row.getByText("Sold out")).toHaveCount(0);

      await demoLogin(page, slug, "waiter");
      await page.goto(orderUrl(slug, table.id));
      await page.getByRole("button", { name: `Mark sold out: ${item.name}` }).click();
      await expect(
        page.getByRole("button", { name: `Mark available: ${item.name}` }),
      ).toBeVisible();

      await expect(async () => {
        await guest.reload();
        await expect(row.getByText("Sold out")).toBeVisible({ timeout: 1000 });
      }).toPass();

      // Back to available from the same screen.
      await page.getByRole("button", { name: `Mark available: ${item.name}` }).click();
      await expect(page.getByRole("button", { name: `Mark sold out: ${item.name}` })).toBeVisible();
      await expect(async () => {
        await guest.reload();
        await expect(row.getByText("Sold out")).toHaveCount(0, { timeout: 1000 });
      }).toPass();
    } finally {
      await setItemAvailable(item.id, true);
      await guest.context().close();
    }
  });
});

test.describe("orders list and closed orders", () => {
  test("an open order shows its state; search by table; a waiter has no Closed today; a manager sees the closed order", async ({
    page,
    browser,
    baseURL,
  }) => {
    const table = billTable(5);
    await cleanTables([table.id]);
    const { orderId, lineIds } = await seedOrder(slug, table.id, [A, B], { send: true });

    await demoLogin(page, slug, "waiter");
    await page.goto(`/r/${slug}/pos`);
    await page.getByRole("link", { name: "Orders" }).click();
    await page.waitForURL(/\/pos\/orders$/);
    await expect(page.getByTestId("orders-header")).toContainText("open order");

    await page.getByLabel("Search by table or order number").fill("E2E-BL5");
    const rows = page.getByTestId("open-order");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Table E2E-BL5");
    await expect(rows).toContainText("Sent");
    await expect(rows).toContainText("50,00");
    // The state chips are a labelled group with a count each.
    await expect(
      page
        .getByRole("group", { name: "Filter by state" })
        .getByRole("button", { name: /^Preparing/ }),
    ).toBeVisible();

    // A waiter has no Closed today tab, and the tab's URL gives the open list.
    await expect(page.getByRole("link", { name: "Closed today" })).toHaveCount(0);
    await page.goto(`/r/${slug}/pos/orders?tab=closed`);
    await page.getByLabel("Search by table or order number").fill("E2E-BL5");
    await expect(page.getByTestId("open-order")).toHaveCount(1);
    await expect(page.getByTestId("closed-order")).toHaveCount(0);
    await expect(page.getByText("No orders were closed today.")).toHaveCount(0);

    // A row opens its order.
    await page.getByLabel("Search by table or order number").fill("e2e-bl5");
    await page.getByTestId("open-order").click();
    await expect(page).toHaveURL(new RegExp(`/pos/tables/${table.id}$`));

    // Pay, serve and close, then it leaves the open list and the manager finds it in Closed today.
    await serveLines(slug, lineIds);
    expect(
      (await rpcPay(WAITER, orderId, { kind: "amount", amount: 5000, tip: 500 })).error,
    ).toBeNull();
    const { version } = await orderRow(orderId);
    const closed = await (
      await signedIn(WAITER)
    ).rpc("pos_close_order", {
      p_tenant_id: tenant,
      p_order_id: orderId,
      p_expected_version: version,
    });
    expect(closed.error).toBeNull();

    const manager = await newPage(browser, baseURL);
    await demoLogin(manager, slug, "manager");
    await manager.goto(`/r/${slug}/pos/orders`);
    await manager.getByLabel("Search by table or order number").fill("E2E-BL5");
    await expect(manager.getByTestId("open-order")).toHaveCount(0);
    await manager.getByRole("link", { name: "Closed today" }).click();
    await expect(manager).toHaveURL(/tab=closed/);
    const closedRow = manager.getByTestId("closed-order").filter({ hasText: "Table E2E-BL5" });
    await expect(closedRow).toHaveCount(1);
    await expect(closedRow).toContainText("Card");
    await expect(closedRow).toContainText("50,00");
    await expect(closedRow).toContainText("tip 5,00");
    await manager.context().close();
  });

  test("variant C: a waiter's session cannot read the payments of a closed order, a manager's can", async () => {
    const table = billTable(5);
    await cleanTables([table.id]);
    const { orderId, lineIds } = await seedOrder(slug, table.id, [A], { send: true });
    await serveLines(slug, lineIds);
    // By item, so the payment also has a payment_lines row.
    const pay = await rpcPay(WAITER, orderId, {
      kind: "items",
      lines: [{ order_line_id: lineIds[0]!, quantity: 1 }],
    });
    expect(pay.error).toBeNull();
    const paymentId = (pay.data as { id: string }).id;

    // The real sessions of the demo users, with the REST endpoint (RLS), as the browser's client does.
    const waiter = await signedIn(WAITER);
    const manager = await signedIn(MANAGER);
    const linesOf = (c: typeof waiter) =>
      c.from("payment_lines").select("payment_id").eq("payment_id", paymentId);
    const read = (c: typeof waiter) => c.from("payments").select("id").eq("order_id", orderId);
    // Open order: members read its payments (the bill needs them).
    expect((await read(waiter)).data).toHaveLength(1);
    expect((await linesOf(waiter)).data).toHaveLength(1);

    const { version } = await orderRow(orderId);
    const closed = await waiter.rpc("pos_close_order", {
      p_tenant_id: tenant,
      p_order_id: orderId,
      p_expected_version: version,
    });
    expect(closed.error).toBeNull();

    const afterWaiter = await read(waiter);
    expect(afterWaiter.error).toBeNull();
    expect(afterWaiter.data).toEqual([]);
    const afterManager = await read(manager);
    expect(afterManager.data).toHaveLength(1);
    // The payment lines of a closed order follow the same rule; orders stay readable.
    expect((await linesOf(waiter)).data).toEqual([]);
    expect((await linesOf(manager)).data).toHaveLength(1);
    const orders = await waiter.from("orders").select("id,status").eq("id", orderId);
    expect(orders.data).toEqual([{ id: orderId, status: "closed" }]);
  });
});

test.describe("bill: tablet, 1280x800 with touch", () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true });

  test("pay the rest with taps, touch-sized buttons", async ({ page }) => {
    const table = billTable(1);
    await cleanTables([table.id]);
    const { lineIds } = await seedOrder(slug, table.id, [A], { send: true });
    await serveLines(slug, lineIds);

    await demoLogin(page, slug, "waiter");
    await page.goto(billUrl(table.id));
    const pay = page.getByRole("button", { name: /^Pay 18,00/ });
    for (const name of ["Cash", "Card", "10%", "Custom"]) {
      const box = await page.getByRole("button", { name, exact: true }).first().boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    expect((await pay.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: "Cash", exact: true }).tap();
    await pay.tap();
    await expect(page.getByTestId("bill-balance")).toHaveText(money("0,00"));
    await page.getByRole("button", { name: "Close order" }).tap();
    await page.waitForURL(/\/r\/bistro\/pos$/);
    expect((await ordersOn(table.id)).map((o) => o.status)).toEqual(["closed"]);
  });
});
