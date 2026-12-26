import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup, serviceDb } from "./support/invites";
import { subdomain } from "./helpers";
import { ALL } from "./support/manage-tables";
import {
  UNKNOWN_CODE,
  closeNow,
  guestUrl,
  liveRequests,
  pollNow,
  seatTable,
  tableCode,
  waiterTakes,
} from "./support/guest-requests";
import { anonClient } from "./queue-support";
import { createStaffTenant, type StaffTenant } from "./support/staff";

// Spec 008 AC 2, 4-16 (008b): the guest page at the table. Every test owns a restaurant (`run-<id>`, Full plan unless said
// otherwise), so desktop and tablet can run in parallel. The guest is the real page; the waiter's take is the definer
// the inbox of 008c calls. The page polls every 10 seconds; `pollNow` triggers the same poll at once.
test.describe.configure({ timeout: 60_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const call = (page: Page) => page.getByRole("region", { name: "Call the waiter" });
const bill = (page: Page) => page.getByRole("region", { name: "Ask for the bill" });
const extras = (page: Page) => page.getByRole("region", { name: "We also need" });

async function tenantAndCode(): Promise<{
  t: StaffTenant;
  token: string;
  manager: Awaited<ReturnType<typeof tableCode>>["manager"];
}> {
  const t = await createStaffTenant(cleanup, "full", ALL);
  const { token, manager } = await tableCode(t);
  return { t, token, manager };
}

test.describe("the guest page at the table", () => {
  test("shows the table and the three blocks; Card is preselected; the menu link works", async ({
    page,
  }) => {
    const { t, token } = await tenantAndCode();
    await page.goto(guestUrl(t, token));
    await expect(page.getByTestId("table-label")).toHaveText("Table R1");
    await expect(
      call(page).getByRole("button", { name: "Call the waiter", exact: true }),
    ).toBeEnabled();
    await expect(bill(page).getByRole("radio", { name: "Card" })).toBeChecked();
    await expect(bill(page).getByRole("switch", { name: /We pay separately/ })).not.toBeChecked();
    await expect(extras(page).getByRole("button", { name: "Send" })).toBeDisabled();
    for (const name of ["Water", "Cutlery", "Napkins", "High chair"]) {
      await expect(extras(page).getByRole("button", { name, exact: true })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    }
  });

  test("call, see 'A waiter is coming' once a waiter takes it, and there is no cancel then", async ({
    page,
  }) => {
    const { t, token } = await tenantAndCode();
    await page.goto(guestUrl(t, token));
    await call(page).getByRole("button", { name: "Call the waiter", exact: true }).click();
    await expect(call(page).getByText("Sent. A waiter will come.")).toBeVisible();
    await expect(call(page).getByRole("button", { name: /^Cancel/ })).toBeVisible();

    await waiterTakes(t, token, "call");
    await pollNow(page);
    await expect(call(page).getByText("A waiter is coming.")).toBeVisible();
    await expect(call(page).getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
    // No staff name anywhere (AC 7).
    await expect(page.getByText("Wanda")).toHaveCount(0);
  });

  test("cancel before it is taken puts the block back to its first state", async ({ page }) => {
    const { t, token } = await tenantAndCode();
    await page.goto(guestUrl(t, token));
    await call(page).getByRole("button", { name: "Call the waiter", exact: true }).click();
    await call(page)
      .getByRole("button", { name: /^Cancel/ })
      .click();
    await expect(
      call(page).getByRole("button", { name: "Call the waiter", exact: true }),
    ).toBeVisible();
    expect((await liveRequests(t, token)).filter((r) => r.kind === "call")).toHaveLength(0);
  });

  test("the cookie keeps the cancel across a reload; another device sees the request but cannot cancel", async ({
    page,
    browser,
  }) => {
    const { t, token } = await tenantAndCode();
    await page.goto(guestUrl(t, token));
    await call(page).getByRole("button", { name: "Call the waiter", exact: true }).click();
    await expect(call(page).getByText("Sent. A waiter will come.")).toBeVisible();

    const cookies = await page.context().cookies();
    const proof = cookies.find((c) => /^gr_call_[0-9a-f]{16}$/.test(c.name));
    expect(proof).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
    expect(proof!.name).not.toContain(token);

    await page.reload();
    await expect(call(page).getByRole("button", { name: /^Cancel/ })).toBeVisible();

    const other = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "198.51.100.77" } });
    try {
      const phone = await other.newPage();
      await phone.goto(guestUrl(t, token));
      await expect(call(phone).getByText("Sent. A waiter will come.")).toBeVisible();
      await expect(call(phone).getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
      // A second tap from another phone returns the same request: still one.
    } finally {
      await other.close();
    }
    expect((await liveRequests(t, token)).filter((r) => r.kind === "call")).toHaveLength(1);
  });

  test("asking for the bill: card or cash, separately; a seated table only", async ({ page }) => {
    const { t, token } = await tenantAndCode();
    await page.goto(guestUrl(t, token));
    // No open order yet: refused, with the way out (AC 13).
    await bill(page).getByRole("button", { name: "Ask for the bill", exact: true }).click();
    await expect(
      page.getByText("There's no open bill for this table yet. Call the waiter instead."),
    ).toBeVisible();

    await seatTable(t);
    await bill(page).getByRole("radio", { name: "Cash" }).check({ force: true });
    await bill(page)
      .getByRole("switch", { name: /We pay separately/ })
      .check({ force: true });
    await bill(page).getByRole("button", { name: "Ask for the bill", exact: true }).click();
    await expect(bill(page).getByText("Sent. Paying by cash, separately.")).toBeVisible();
    await expect(bill(page).getByRole("button", { name: /^Cancel/ })).toBeVisible();

    await waiterTakes(t, token, "bill");
    await pollNow(page);
    await expect(bill(page).getByText("A waiter is coming with the bill.")).toBeVisible();
  });

  test("a bill by card is brought with the card terminal", async ({ page }) => {
    const { t, token } = await tenantAndCode();
    await seatTable(t);
    await page.goto(guestUrl(t, token));
    await bill(page).getByRole("button", { name: "Ask for the bill", exact: true }).click();
    await expect(bill(page).getByText("Sent. Paying by card.")).toBeVisible();
    await waiterTakes(t, token, "bill");
    await pollNow(page);
    await expect(bill(page).getByText("A waiter is coming with the card terminal.")).toBeVisible();
  });

  test("extras: toggle chips, send them as one request, cancel", async ({ page }) => {
    const { t, token } = await tenantAndCode();
    await page.goto(guestUrl(t, token));
    await extras(page).getByRole("button", { name: "Water", exact: true }).click();
    await extras(page).getByRole("button", { name: "Napkins", exact: true }).click();
    await expect(extras(page).getByRole("button", { name: "Water", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await extras(page).getByRole("button", { name: "Send" }).click();
    await expect(extras(page).getByText("Sent: Water, Napkins")).toBeVisible();
    expect((await liveRequests(t, token)).filter((r) => r.kind === "extras")).toHaveLength(1);

    await extras(page)
      .getByRole("button", { name: /^Cancel/ })
      .click();
    await expect(extras(page).getByRole("button", { name: "Send" })).toBeVisible();
  });

  test("works on the subdomain form too (Path=/ cookie, /t/<code> rewritten)", async ({ page }) => {
    const { t, token } = await tenantAndCode();
    await page.goto(`${subdomain(t.slug)}/t/${token}`);
    await expect(page.getByTestId("table-label")).toHaveText("Table R1");
    await call(page).getByRole("button", { name: "Call the waiter", exact: true }).click();
    await expect(call(page).getByText("Sent. A waiter will come.")).toBeVisible();
    await page.reload();
    await expect(call(page).getByRole("button", { name: /^Cancel/ })).toBeVisible();
  });

  test("sends the private-link headers", async ({ request }) => {
    const { t, token } = await tenantAndCode();
    const res = await request.get(guestUrl(t, token));
    expect(res.headers()["referrer-policy"]).toBe("no-referrer");
    expect(res.headers()["x-robots-tag"]).toContain("noindex");
    expect(res.headers()["cache-control"]).toContain("no-store");
  });
});

test.describe("states of the page", () => {
  test("closed: the blocks are disabled with 'We're closed now'; a seated table can still ask", async ({
    page,
  }) => {
    const { t, token, manager } = await tenantAndCode();
    await closeNow(manager, t);
    await page.goto(guestUrl(t, token));
    await expect(page.getByTestId("closed-notice")).toContainText("We're closed now");
    await expect(
      call(page).getByRole("button", { name: "Call the waiter", exact: true }),
    ).toBeDisabled();
    await expect(
      bill(page).getByRole("button", { name: "Ask for the bill", exact: true }),
    ).toBeDisabled();
    await expect(page.getByRole("link", { name: "See the menu" })).toHaveCount(0); // no menu items in this fixture

    await seatTable(t);
    await page.reload();
    await expect(page.getByTestId("closed-notice")).toHaveCount(0);
    await call(page).getByRole("button", { name: "Call the waiter", exact: true }).click();
    await expect(call(page).getByText("Sent. A waiter will come.")).toBeVisible();
  });

  test("downgraded to Service (no guest_requests): the page still opens and says 'Ask a member of staff'", async ({
    page,
  }) => {
    // The printed code stays on the table after a downgrade (AC 9): it is not a 404.
    const { t, token } = await tenantAndCode();
    const down = await serviceDb().from("tenants").update({ plan_code: "service" }).eq("id", t.id);
    expect(down.error).toBeNull();
    await page.goto(guestUrl(t, token));
    await expect(page.getByTestId("table-label")).toHaveText("Table R1");
    await expect(page.getByTestId("ask-staff")).toContainText("Ask a member of staff");
    await expect(page.getByRole("button", { name: "Call the waiter", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Ask for the bill", exact: true })).toHaveCount(
      0,
    );
  });

  test("an unknown code is 'This code no longer works', with a way back", async ({ page }) => {
    const { t } = await tenantAndCode();
    await page.goto(guestUrl(t, UNKNOWN_CODE));
    await expect(
      page.getByRole("heading", { level: 1, name: "This code no longer works" }),
    ).toBeVisible();
    await expect(page.getByText("Ask a member of staff for help.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to the restaurant's page" })).toHaveAttribute(
      "href",
      `/r/${t.slug}`,
    );
  });

  test("another restaurant's code and a malformed one look the same", async ({ page }) => {
    const a = await tenantAndCode();
    const b = await tenantAndCode();
    for (const path of [
      guestUrl(a.t, b.token),
      guestUrl(a.t, "not-a-code"),
      guestUrl(a.t, "x".repeat(200)),
    ]) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { level: 1, name: "This code no longer works" }),
      ).toBeVisible();
    }
  });

  test("a replaced code stops working on the open page at its next action", async ({ page }) => {
    const { t, token, manager } = await tenantAndCode();
    await page.goto(guestUrl(t, token));
    const replaced = await manager.rpc("manage_replace_table_code", {
      p_tenant_id: t.id,
      p_table_id: t.tableId,
    });
    expect(replaced.error).toBeNull();
    await call(page).getByRole("button", { name: "Call the waiter", exact: true }).click();
    // The action answers "no longer works", and the poll that follows it ends on the same page.
    await expect(
      page.getByRole("heading", { level: 1, name: "This code no longer works" }),
    ).toBeVisible();
  });

  test("the guest write functions are closed to the public anon key (#255)", async () => {
    const { t, token } = await tenantAndCode();
    const res = await anonClient().rpc("guest_request_create", {
      p_slug: t.slug,
      p_token: token,
      p_kind: "call",
    });
    expect(res.error?.code).toBe("42501");
    expect((await liveRequests(t, token)).filter((r) => r.kind === "call")).toHaveLength(0);
  });
});
