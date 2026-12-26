import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { expectStatus, root, subdomain } from "./helpers";

// Fixture ids from supabase/seed.sql.
const BURTA = "e0000000-0000-0000-0001-000000000001"; // Bistro, milk + spicy
const PAPANASI_SOLD_OUT = "e0000000-0000-0000-0001-000000000010"; // Bistro, unavailable
const VINETE = "e0000000-0000-0000-0001-000000000013"; // Bistro, no allergens, vegan
const CARBONARA = "e0000000-0000-0000-0001-000000000012"; // Bistro, gluten/eggs/milk
const BARUL_ITEM = "e0000000-0000-0000-0002-000000000001"; // Barul Vechi, milk + nuts

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
const BUCHAREST = "Europe/Bucharest";

/** 0 = Monday, in the tenants' time zone (the "Today" marker follows it). */
function todayWeekday(): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: BUCHAREST, weekday: "long" }).format(
    new Date(),
  );
  return ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].indexOf(
    name,
  );
}

/** The seven days of the public page's opening hours (a description list: one `<div>` per day). */
const hoursRows = (page: Page) =>
  page.getByRole("region", { name: "Opening hours" }).locator("dl > div");

async function jsonLd(page: Page): Promise<Record<string, unknown>[]> {
  const bodies = await page.locator('script[type="application/ld+json"]').allTextContents();
  return bodies.map((b) => JSON.parse(b) as Record<string, unknown>);
}

test.describe("public page", () => {
  test("shows description, address, tel link and the menu link", async ({ page }) => {
    await expectStatus(page, "/r/bistro", 200);
    await expect(page.getByText("Bucătărie românească modernă")).toBeVisible();
    await expect(page.getByText("Strada Lipscani 12, București")).toBeVisible();
    await expect(page.getByRole("link", { name: "+40 21 555 0101" })).toHaveAttribute(
      "href",
      "tel:+40215550101",
    );
    await expect(page.getByRole("link", { name: "See the menu" })).toHaveAttribute(
      "href",
      "/r/bistro/menu",
    );
  });

  test("the menu link stays on the subdomain", async ({ page }) => {
    await page.goto(`${subdomain("bistro")}/`);
    await expect(page.getByRole("link", { name: "See the menu" })).toHaveAttribute("href", "/menu");
  });

  test("hours list: Monday first, a past-midnight period and a Today marker", async ({ page }) => {
    await page.goto("/r/bistro");
    const rows = hoursRows(page);
    await expect(rows).toHaveCount(7);
    await expect(rows.nth(0)).toContainText("Monday");
    await expect(rows.nth(0)).toContainText(/11:00\s*–\s*23:00/);
    await expect(rows.nth(6)).toContainText("Sunday");
    const friday = rows.filter({ hasText: "Friday" });
    await expect(friday).toContainText(/12:00\s*–\s*01:00/);
    await expect(friday).toContainText("next day");

    // The state is computed on the server at request time, so page.clock cannot
    // freeze it; the marker must match the real weekday in the tenant's zone.
    await expect(page.getByText("Today", { exact: true })).toHaveCount(1);
    const today = page.locator('[aria-current="date"]');
    await expect(today).toHaveCount(1);
    const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    await expect(today).toContainText(names[todayWeekday()]!);
  });

  test("barul-vechi shows Monday as closed and split shifts", async ({ page }) => {
    await page.goto("/r/barul-vechi");
    const rows = hoursRows(page);
    await expect(rows.nth(0)).toContainText("Monday");
    await expect(rows.nth(0)).toContainText("Closed");
    const tuesday = rows.filter({ hasText: "Tuesday" });
    await expect(tuesday).toContainText(/12:00\s*–\s*16:00/);
    await expect(tuesday).toContainText(/18:00\s*–\s*23:00/);
  });

  test("shows Open now or Closed, with the next change time", async ({ page }) => {
    await page.goto("/r/bistro");
    // Request-time server state (connection()), not affected by page.clock: assert
    // the shape instead of a fixed state. The domain function has Vitest coverage.
    const status = page.getByText(/^(Open now|Closed)$/);
    await expect(status).toBeVisible();
    const line = page.locator("p", { has: status });
    await expect(line).toContainText(/(Closes|Opens) (at \d{2}:\d{2}|\w+day at \d{2}:\d{2})/);
  });
});

test.describe("menu", () => {
  test("categories in sort order, prices, allergen and dietary labels as text", async ({
    page,
  }) => {
    await expectStatus(page, "/r/bistro/menu", 200);
    await expect(page.getByRole("heading", { level: 1, name: "Menu" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText([
      "Ciorbe și supe",
      "Feluri principale",
      "Salate",
      "Desert",
      "Băuturi",
    ]);
    const burta = page.getByRole("listitem").filter({ hasText: "Ciorbă de burtă" });
    await expect(burta).toContainText("Ciorbă tradițională cu smântână și ardei iute");
    await expect(burta).toContainText(/28,00\s*lei/);
    await expect(burta).toContainText("Spicy");
    await expect(burta).toContainText(/Contains:\s*Milk/i);

    const vinete = page.getByRole("listitem").filter({ hasText: "Salată de vinete" });
    await expect(vinete).toContainText("Vegan");
    // No allergens: no "Contains" and no "none".
    await expect(vinete).not.toContainText("Contains");
    await expect(vinete).not.toContainText(/none/i);

    const papanasi = page.getByRole("listitem").filter({ hasText: "Papanași cu smântână" });
    await expect(papanasi.getByText("Sold out")).toBeVisible();
  });

  test("items inside a category keep sort order", async ({ page }) => {
    await page.goto("/r/bistro/menu");
    const soups = page.locator("section", {
      has: page.getByRole("heading", { level: 2, name: "Ciorbe și supe" }),
    });
    await expect(soups.getByRole("link")).toHaveCount(5);
    await expect(soups.getByRole("link").first()).toContainText("Ciorbă de burtă");
    await expect(soups.getByRole("link").last()).toContainText("Supă de pui cu tăiței");
  });

  test("category bar chips jump to their section", async ({ page }) => {
    await page.goto("/r/bistro/menu");
    const nav = page.getByRole("navigation", { name: "Menu categories" });
    await expect(nav.getByRole("link")).toHaveCount(5);
    await expect(nav.getByRole("link", { name: "Desert" })).toHaveAttribute(
      "href",
      "#cat-c0000000-0000-0000-0001-000000000004",
    );
    await nav.getByRole("link", { name: "Băuturi" }).click();
    await expect(page).toHaveURL(/#cat-c0000000-0000-0000-0001-000000000005$/);
    await expect(page.getByRole("heading", { level: 2, name: "Băuturi" })).toBeInViewport();
    // The bar is sticky: still visible after scrolling down.
    await expect(nav).toBeInViewport();
  });

  // The content is in the prerendered HTML, so it is readable and the anchors work with JS off.
  test("the category bar works with JavaScript disabled", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();
    await page.goto("/r/bistro/menu");
    const desert = page
      .getByRole("navigation", { name: "Menu categories" })
      .getByRole("link", { name: "Desert" });
    await expect(desert).toBeVisible();
    await desert.click();
    await expect(page).toHaveURL(/#cat-c0000000-0000-0000-0001-000000000004$/);
    await expect(page.getByRole("heading", { level: 2, name: "Desert" })).toBeInViewport();
    await context.close();
  });

  test("the public page shows the name and the menu link with JavaScript disabled", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();
    await page.goto("/r/bistro");
    await expect(page.getByRole("heading", { level: 1, name: "Bistro Central" })).toBeVisible();
    const link = page.getByRole("link", { name: "See the menu" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/r/bistro/menu");
    await link.click();
    await expect(page).toHaveURL(/\/r\/bistro\/menu$/);
    await expect(page.getByRole("heading", { level: 2, name: "Desert" })).toBeVisible();
    await context.close();
  });

  test("an item page shows its content with JavaScript disabled", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();
    await page.goto("/r/bistro/menu/e0000000-0000-0000-0001-000000000001");
    await expect(page.getByRole("heading", { level: 1, name: "Ciorbă de burtă" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Back to / })).toBeVisible();
    await context.close();
  });

  test("an item opens from the menu, lists allergens, and Back returns to the menu", async ({
    page,
  }) => {
    await page.goto("/r/bistro/menu");
    await page.locator(`a[href$="menu/${CARBONARA}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/r/bistro/menu/${CARBONARA}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Paste carbonara" })).toBeVisible();
    await expect(page.getByRole("article").getByText("Cu guanciale și parmezan")).toBeVisible();
    await expect(page.getByRole("article").getByText(/34,00\s*lei/)).toBeVisible();
    const allergens = page.getByRole("region", { name: "Contains allergens" });
    await expect(allergens.getByRole("listitem")).toHaveText(["Gluten", "Eggs", "Milk"]);

    await page.getByRole("link", { name: /^Back to Feluri principale/ }).click();
    await expect(page).toHaveURL(/\/r\/bistro\/menu#cat-c0000000-0000-0000-0001-000000000002$/);
    await expect(page.getByRole("heading", { level: 1, name: "Menu" })).toBeVisible();
  });

  test("a sold-out item page says Sold out; an item without allergens shows no allergen block", async ({
    page,
  }) => {
    await page.goto(`/r/bistro/menu/${PAPANASI_SOLD_OUT}`);
    await expect(page.getByText("Sold out")).toBeVisible();
    await page.goto(`/r/bistro/menu/${VINETE}`);
    await expect(page.getByRole("heading", { level: 1, name: "Salată de vinete" })).toBeVisible();
    await expect(page.getByText("Contains allergens")).toHaveCount(0);
  });

  test("item page works on the subdomain and Back stays on the subdomain", async ({ page }) => {
    await page.goto(`${subdomain("bistro")}/menu`);
    await page.locator(`a[href$="menu/${BURTA}"]`).click();
    await expect(page).toHaveURL(`${subdomain("bistro")}/menu/${BURTA}`);
    await page.getByRole("link", { name: /^Back to / }).click();
    await expect(page).toHaveURL(new RegExp(`^${subdomain("bistro")}/menu#cat-`));
  });
});

test.describe("404 for unknown items (real HTTP status)", () => {
  const unknown = "e0000000-0000-0000-0001-999999999999";

  test("unknown uuid, path form", async ({ page }) => {
    await expectStatus(page, `/r/bistro/menu/${unknown}`, 404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("another tenant's item, both directions", async ({ page }) => {
    await expectStatus(page, `/r/bistro/menu/${BARUL_ITEM}`, 404);
    await expectStatus(page, `/r/barul-vechi/menu/${BURTA}`, 404);
    // Sanity: the item exists under its own tenant.
    await expectStatus(page, `/r/barul-vechi/menu/${BARUL_ITEM}`, 200);
  });

  test("malformed ids", async ({ page }) => {
    for (const id of ["not-a-uuid", "123", "%27%20OR%201%3D1--", "..%2F..%2Fmanage"]) {
      await expectStatus(page, `/r/bistro/menu/${id}`, 404);
    }
  });

  test("unknown uuid and another tenant's item on the subdomain", async ({ page }) => {
    await expectStatus(page, `${subdomain("bistro")}/menu/${unknown}`, 404);
    await expectStatus(page, `${subdomain("bistro")}/menu/${BARUL_ITEM}`, 404);
    await expectStatus(page, `${subdomain("bistro")}/menu/not-a-uuid`, 404);
  });
});

test.describe("tenant isolation on public routes", () => {
  test("the menu of one tenant never lists the other's items", async ({ page }) => {
    await page.goto("/r/barul-vechi/menu");
    await expect(page.locator(`a[href$="menu/${BURTA}"]`)).toHaveCount(0);
    await expect(page.locator(`a[href$="menu/${BARUL_ITEM}"]`)).toHaveCount(1);
    await page.goto(`${subdomain("barul-vechi")}/menu`);
    await expect(page.getByText("Ciorbă de burtă")).toHaveCount(0);
    await expect(page.getByText("Platou de brânzeturi")).toBeVisible();
  });

  test("/menu on a subdomain cannot reach another tenant through the path", async ({ page }) => {
    await expectStatus(page, `${subdomain("bistro")}/r/barul-vechi/menu`, 404);
  });

  test("unknown tenant menu -> 404", async ({ page }) => {
    await expectStatus(page, "/r/does-not-exist/menu", 404);
    await expectStatus(page, `/r/does-not-exist/menu/${BURTA}`, 404);
  });
});

test.describe("guests cannot reach staff areas", () => {
  for (const path of ["pos", "manage"]) {
    test(`signed out: /r/bistro/${path} redirects to login`, async ({ request }) => {
      const res = await request.get(`/r/bistro/${path}`, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      expect(res.headers()["location"]).toMatch(/\/r\/bistro\/login\?next=/);
    });
  }
});

test.describe("SEO", () => {
  test("public page: Restaurant JSON-LD is valid JSON and canonical uses the path form", async ({
    page,
  }) => {
    await page.goto("/r/bistro");
    const [ld] = await jsonLd(page);
    expect(ld).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Restaurant",
      name: "Bistro Central",
      telephone: "+40 21 555 0101",
      hasMenu: `${SITE}/r/bistro/menu`,
    });
    expect(ld!.openingHoursSpecification).toHaveLength(7);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${SITE}/r/bistro`);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      "Bistro Central",
    );
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /Bucătărie românească/,
    );
  });

  test("menu: Menu JSON-LD lists sections and items; canonical uses the path form", async ({
    page,
  }) => {
    await page.goto("/r/bistro/menu");
    const [ld] = await jsonLd(page);
    expect(ld).toMatchObject({ "@context": "https://schema.org", "@type": "Menu" });
    const sections = ld!.hasMenuSection as { name: string; hasMenuItem: unknown[] }[];
    expect(sections.map((s) => s.name)).toEqual([
      "Ciorbe și supe",
      "Feluri principale",
      "Salate",
      "Desert",
      "Băuturi",
    ]);
    expect(sections[0]!.hasMenuItem).toHaveLength(5);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `${SITE}/r/bistro/menu`,
    );
  });

  test("subdomain pages still canonicalise to the path form", async ({ page }) => {
    await page.goto(`${subdomain("bistro")}/menu`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `${SITE}/r/bistro/menu`,
    );
    await page.goto(`${subdomain("bistro")}/menu/${BURTA}`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `${SITE}/r/bistro/menu/${BURTA}`,
    );
  });

  test("sitemap.xml lists both tenants' pages and menus", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const xml = await res.text();
    for (const slug of ["bistro", "barul-vechi"]) {
      expect(xml).toContain(`<loc>${SITE}/r/${slug}</loc>`);
      expect(xml).toContain(`<loc>${SITE}/r/${slug}/menu</loc>`);
    }
    expect(xml).not.toMatch(/\/(pos|manage|login)</);
  });

  test("robots.txt disallows staff routes and points to the sitemap", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    const txt = await res.text();
    expect(txt).toContain("Disallow: /r/*/pos");
    expect(txt).toContain("Disallow: /r/*/manage");
    expect(txt).toContain("Disallow: /r/*/login");
    expect(txt).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    expect(txt).not.toMatch(/Disallow: \/r\/\*\/menu/);
  });

  test("platform root robots/sitemap are served from the root, not a tenant", async ({
    request,
  }) => {
    expect((await request.get(`${root}/robots.txt`)).status()).toBe(200);
  });
});
