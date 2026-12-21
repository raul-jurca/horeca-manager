import { expect, test } from "@playwright/test";
import { expectStatus, subdomain } from "./helpers";

test.describe("landing page (AC: platform landing)", () => {
  test("renders the title and links to both demo restaurants", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: "Restaurant Platform" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Bistro Central/ })).toHaveAttribute(
      "href",
      "/r/bistro",
    );
    await expect(page.getByRole("link", { name: /Barul Vechi/ })).toHaveAttribute(
      "href",
      "/r/barul-vechi",
    );
  });

  test("a demo link opens the restaurant", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /Bistro Central/ }).click();
    await expect(page).toHaveURL(/\/r\/bistro$/);
    await expect(page.getByRole("heading", { level: 1, name: "Bistro Central" })).toBeVisible();
  });
});

test.describe("tenant by path", () => {
  test("home shows the name; the menu shows categories, lei prices and the sold-out label", async ({
    page,
  }) => {
    await expectStatus(page, "/r/bistro", 200);
    await expect(page.getByRole("heading", { level: 1, name: "Bistro Central" })).toBeVisible();

    await expectStatus(page, "/r/bistro/menu", 200);
    await expect(page.getByRole("heading", { level: 2, name: "Ciorbe și supe" })).toBeVisible();
    // Ciorbă de burtă costs 28.00 lei (ro-RO number, non-breaking space before "lei").
    const burta = page.getByRole("listitem").filter({ hasText: "Ciorbă de burtă" });
    await expect(burta).toContainText(/28,00\s*lei/);
    // Papanași cu smântână is seeded unavailable.
    const unavailable = page.getByRole("listitem").filter({ hasText: "Papanași cu smântână" });
    await expect(unavailable.getByText("Sold out")).toBeVisible();
    await expect(burta.getByText("Sold out")).toHaveCount(0);
    // Rows are links to the item page.
    await expect(burta.getByRole("link")).toHaveAttribute("href", /menu\/e0000000-/);
  });

  test("the other tenant shows its own menu, not bistro's", async ({ page }) => {
    await page.goto("/r/barul-vechi");
    await expect(page.getByRole("heading", { level: 1, name: "Barul Vechi" })).toBeVisible();
    await page.goto("/r/barul-vechi/menu");
    await expect(page.getByText("Platou de brânzeturi")).toBeVisible();
    await expect(page.getByText("Ciorbă de burtă")).toHaveCount(0);
  });
});

test.describe("tenant by subdomain", () => {
  test("bistro.localhost serves the same restaurant", async ({ page }) => {
    await expectStatus(page, `${subdomain("bistro")}/`, 200);
    await expect(page.getByRole("heading", { level: 1, name: "Bistro Central" })).toBeVisible();
    await expectStatus(page, `${subdomain("bistro")}/menu`, 200);
    await expect(page.getByRole("heading", { level: 2, name: "Ciorbe și supe" })).toBeVisible();
  });
});

test.describe("unknown tenants and routing guards", () => {
  test("unknown tenant -> 404 and the not-found page", async ({ page }) => {
    await expectStatus(page, "/r/does-not-exist", 404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("reserved slug /r/www -> 404", async ({ page }) => {
    await expectStatus(page, "/r/www", 404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("a tenant subdomain never serves another tenant's /r/ path", async ({ page }) => {
    await expectStatus(page, `${subdomain("bistro")}/r/barul-vechi`, 404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("unknown subdomain does not serve a restaurant", async ({ page }) => {
    const response = await page.goto(`${subdomain("does-not-exist")}/`);
    expect(response?.status()).toBe(404);
  });
});

test.describe("demo banner", () => {
  for (const [name, url] of [
    ["landing", "/"],
    ["tenant page", "/r/bistro"],
    ["login page", "/r/bistro/login"],
    ["404 page", "/r/does-not-exist"],
  ] as const) {
    test(`is visible on the ${name}`, async ({ page }) => {
      await page.goto(url);
      await expect(page.getByRole("note")).toContainText("data resets every night");
    });
  }
});
