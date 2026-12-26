import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, unlockManage } from "./helpers";
import { Cleanup, serviceDb } from "./support/invites";
import { clientFor, openManageSession } from "./support/staff";
import {
  addCategory,
  addItem,
  cancelOrder,
  openManagePage,
  openOrderWith,
  publicMenuUrl,
  publicUrl,
  settingsUrl,
  tenantWith,
} from "./support/manage-menu";

// Spec 006 AC 6 (profile, owner-only fields, timezone refusal, cache tag), AC 8 (money display) and AC 37 (demo
// tenant: profile text read-only). Every test builds its own restaurant, so desktop and tablet run side by side.
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const status = (page: Page) => page.getByRole("status");
/** An error result line: `Notice` makes an error an `alert`. The field errors are alerts too, so take the notice by its text. */
const errorLine = (page: Page, text: string) =>
  page.getByRole("alert").filter({ hasText: text }).first();

test.describe("profile", () => {
  test("the owner edits the profile and the public page shows it at once (cache tag)", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    // Prime the public page's cache with the old name: the save must refresh it, not wait for a timeout.
    await page.goto(publicUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: t.name })).toBeVisible();

    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await page.getByLabel("Restaurant name").fill("Taverna Nouă");
    await page.getByLabel("Description").fill("Mâncare de casă lângă gară.");
    await page.getByLabel("Address").fill("Strada Mare 7, Cluj");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(status(page).filter({ hasText: "Profile saved." })).toBeVisible();

    await page.goto(publicUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: "Taverna Nouă" })).toBeVisible();
    await expect(page.getByText("Mâncare de casă lângă gară.")).toBeVisible();
    await expect(page.getByText("Strada Mare 7, Cluj")).toBeVisible();
  });

  test("a blank name and a bad phone are refused, nothing is saved", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await page.getByLabel("Restaurant name").fill("   ");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(errorLine(page, "Check the highlighted fields and try again.")).toBeVisible();

    await page.getByLabel("Restaurant name").fill("Valid Name");
    await page.getByLabel("Phone").fill("abc");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(errorLine(page, "Check the highlighted fields and try again.")).toBeVisible();
    const row = await serviceDb().from("tenants").select("name").eq("slug", t.slug).single();
    expect(row.data?.name).toBe(t.name);
  });

  // A value the Zod schema refuses names its field (first issue), so the form highlights it.
  test("a refused name or phone is highlighted with its message", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await page.getByLabel("Restaurant name").fill("   ");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Type a name, up to 120 characters.")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Restaurant name" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  test("the owner picks another country and is told what changes", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await expect(page.getByText(/^Phone numbers typed from now on use/)).toHaveCount(0);
    await page.getByLabel("Country").selectOption("DE");
    await expect(
      page.getByText(
        "Phone numbers typed from now on use +49. Numbers already saved are unchanged.",
      ),
    ).toBeVisible();
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(status(page).filter({ hasText: "Profile saved." })).toBeVisible();
    const row = await serviceDb().from("tenants").select("country").eq("slug", t.slug).single();
    expect(row.data?.country).toBe("DE");
  });

  test("a manager sees timezone and country read-only, can still save the text, and the database refuses the rest", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "manager", settingsUrl(t), "Settings");
    await expect(page.getByLabel("Timezone")).toHaveCount(0);
    await expect(page.getByLabel("Country")).toHaveCount(0);
    await expect(page.getByText("Europe/Bucharest", { exact: true })).toBeVisible();
    await expect(page.getByText("Only an owner can change this.")).toHaveCount(2);

    await page.getByLabel("Address").fill("Piața Unirii 1");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(status(page).filter({ hasText: "Profile saved." })).toBeVisible();

    // Bypassing the form: the definer function refuses a manager's timezone and country, and nothing changes.
    const manager = await openManageSession(await clientFor(t.user.manager!), t.id);
    for (const extra of [{ p_timezone: "Europe/Berlin" }, { p_country: "DE" }]) {
      const res = await manager.rpc("manage_update_profile", {
        p_tenant_id: t.id,
        p_name: t.name,
        p_description: null,
        p_address: "Piața Unirii 1",
        p_phone: null,
        ...extra,
      });
      expect(res.error, JSON.stringify(extra)).not.toBeNull();
    }
    const row = await serviceDb()
      .from("tenants")
      .select("timezone, country")
      .eq("slug", t.slug)
      .single();
    expect(row.data).toEqual({ timezone: "Europe/Bucharest", country: "RO" });
  });

  test("the timezone cannot change while an order is open (the page says why), and can once it is cleared", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const cat = await addCategory(await clientFor(t.user.owner!), t, "Mains");
    const item = await addItem(await clientFor(t.user.owner!), t, cat, "Tzfish", 3000);
    const { orderId, waiter } = await openOrderWith(t, [item]);

    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await page.getByLabel("Timezone").selectOption("Europe/Berlin");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(
      errorLine(
        page,
        "The timezone cannot change yet: an order is open. Close open orders, move future bookings and clear the queue first.",
      ),
    ).toBeVisible();
    let row = await serviceDb().from("tenants").select("timezone").eq("slug", t.slug).single();
    expect(row.data?.timezone).toBe("Europe/Bucharest");

    await cancelOrder(waiter, t, orderId);
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(status(page).filter({ hasText: "Profile saved." })).toBeVisible();
    row = await serviceDb().from("tenants").select("timezone").eq("slug", t.slug).single();
    expect(row.data?.timezone).toBe("Europe/Berlin");
  });

  test("the demo restaurant's name, description, address and phone are read-only", async ({
    page,
  }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    await page.goto("/r/bistro/manage/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(
      page.getByText(
        "This is the demo restaurant: the name, description, address and phone are read-only.",
      ),
    ).toBeVisible();
    for (const name of ["Restaurant name", "Description", "Address", "Phone"]) {
      await expect(page.getByRole("textbox", { name }), name).toBeDisabled();
    }
    await expect(page.getByRole("button", { name: "Save profile" })).toHaveCount(0);
    // The hours and the money display stay editable on the demo.
    await expect(page.getByRole("button", { name: "Save opening hours" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Save format" })).toBeEnabled();
  });
});

test.describe("money display", () => {
  test("the preview follows the fields, and a saved format shows on the public menu prices", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Cheapfish", 4200);
    // Prime the cache with the default format.
    await page.goto(publicMenuUrl(t));
    await expect(page.getByRole("link", { name: /Cheapfish/ })).toContainText(/42,00\slei/);

    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    const preview = page.getByTestId("money-preview");
    await expect(preview).toHaveText([/^0,50\slei$/, /^42,00\slei$/, /^1\.234,50\slei$/]);
    await expect(
      page.getByText("Set by the platform. Changing it relabels prices without converting."),
    ).toBeVisible();

    await page.getByLabel("Currency symbol").fill("€");
    await page.getByLabel("Symbol position").selectOption({ label: "Before the amount" });
    await expect(preview).toHaveText([/^€\s0,50$/, /^€\s42,00$/, /^€\s1\.234,50$/]);
    await page.getByLabel("Decimal separator").selectOption({ label: "Dot ( . )" });
    await page.getByLabel("Thousands separator").selectOption({ label: "Comma ( , )" });
    await expect(preview).toHaveText([/^€\s0\.50$/, /^€\s42\.00$/, /^€\s1,234\.50$/]);

    await page.getByRole("button", { name: "Save format" }).click();
    await expect(status(page).filter({ hasText: "Amount format saved." })).toBeVisible();

    await page.goto(publicMenuUrl(t));
    await expect(page.getByRole("link", { name: /Cheapfish/ })).toContainText(/€\s42\.00/);
    await expect(page.getByRole("link", { name: /Cheapfish/ })).not.toContainText("lei");
  });

  test("the spec's example: euro before the amount with a space shows '€ 42,00'", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Eurofish", 4200);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await page.getByLabel("Currency symbol").fill("€");
    await page.getByLabel("Symbol position").selectOption({ label: "Before the amount" });
    await page.getByRole("button", { name: "Save format" }).click();
    await expect(status(page).filter({ hasText: "Amount format saved." })).toBeVisible();
    await page.goto(publicMenuUrl(t));
    await expect(page.getByRole("link", { name: /Eurofish/ })).toContainText(/€\s42,00/);
  });

  test("equal separators and a blank symbol are refused before anything is saved", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await page.getByLabel("Decimal separator").selectOption({ label: "Dot ( . )" });
    await expect(page.getByText("The two separators must differ.")).toBeVisible();
    await page.getByRole("button", { name: "Save format" }).click();
    await expect(errorLine(page, "The two separators must differ.")).toBeVisible();

    await page.getByLabel("Decimal separator").selectOption({ label: "Comma ( , )" });
    await page.getByLabel("Currency symbol").fill("  ");
    await page.getByRole("button", { name: "Save format" }).click();
    await expect(errorLine(page, "Type a symbol, 1 to 8 characters.")).toBeVisible();
    const row = await serviceDb()
      .from("tenants")
      .select("currency_symbol")
      .eq("slug", t.slug)
      .single();
    expect(row.data?.currency_symbol).toBe("lei");
  });

  test("a manager can change the money display too", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "manager", settingsUrl(t), "Settings");
    await page.getByLabel("Currency symbol").fill("RON");
    await page.getByRole("button", { name: "Save format" }).click();
    await expect(status(page).filter({ hasText: "Amount format saved." })).toBeVisible();
    const row = await serviceDb()
      .from("tenants")
      .select("currency_symbol")
      .eq("slug", t.slug)
      .single();
    expect(row.data?.currency_symbol).toBe("RON");
  });
});
