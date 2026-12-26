import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { PORT, subdomain } from "./helpers";
import { clearMailTo, mailBody, waitForMailTo } from "./support/mailpit";
import {
  NAME,
  SLUG as BOOK_SLUG,
  bookAsGuest,
  cleanupReservations,
  firstFreeSlot,
  guestEmail,
  guestPhone,
  linkTitle,
} from "./reservations-support";

// Spec 007 AC 18, 22 to 24 (007c): the legal pages, the links to them, and the privacy line of a booking email.
// The links are absolute URLs on the platform host (NEXT_PUBLIC_SITE_URL), which is what the tests run against
// (CONTRIBUTING.md sets it to the base URL).

const SITE = `http://localhost:${PORT}`;

test.describe("the pages", () => {
  test("/privacy says who processes it, the rights and ANSPDCP, and promises 24 hours", async ({
    page,
  }) => {
    const response = await page.goto("/privacy");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Who processes it" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Your rights" })).toBeVisible();
    const body = page.locator("main");
    await expect(body).toContainText("within 24 hours after your visit");
    await expect(body).toContainText("ANSPDCP");
    await expect(body).toContainText("the platform operator"); // no operator configured here
    await expect(page.getByText(/^Last updated: /)).toBeVisible();
    await expect(page).toHaveTitle(/Privacy/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Privacy");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/privacy$/);
    // no cookie banner
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /accept|agree|allow/i })).toHaveCount(0);
  });

  test("/terms renders, and the two pages link to each other", async ({ page }) => {
    const response = await page.goto("/terms");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Terms" })).toBeVisible();
    await expect(page.locator("main")).toContainText("The demo restaurant is fictional");
    await page
      .getByRole("navigation", { name: "Legal" })
      .getByRole("link", { name: "Privacy" })
      .click();
    await expect(page).toHaveURL(/\/privacy$/);
    await page
      .getByRole("navigation", { name: "Legal" })
      .getByRole("link", { name: "Terms" })
      .click();
    await expect(page).toHaveURL(/\/terms$/);
  });

  test("the platform landing page links both", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Legal" });
    await expect(nav.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
    await expect(nav.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  });

  test("fit a 390 px phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    for (const path of ["/privacy", "/terms"]) {
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
});

/** The privacy and terms links of a page, as absolute URLs on the platform host. */
async function expectLegalLinks(page: Page, scope = page.locator("body")) {
  await expect(scope.getByRole("link", { name: /^Privacy/ }).first()).toHaveAttribute(
    "href",
    `${SITE}/privacy`,
  );
  await expect(scope.getByRole("link", { name: /^Terms/ }).first()).toHaveAttribute(
    "href",
    `${SITE}/terms`,
  );
}

test.describe("the links on a restaurant's pages", () => {
  for (const where of ["path", "subdomain"] as const) {
    const base = (slug: string) => (where === "path" ? `/r/${slug}` : subdomain(slug));

    test(`public footer, booking form and queue form (${where} host)`, async ({ page }) => {
      await page.goto(`${base(BOOK_SLUG)}`);
      await expectLegalLinks(page, page.getByRole("contentinfo"));

      await page.goto(`${base(BOOK_SLUG)}/book`);
      const line = page.getByTestId("consent-line");
      await expect(line).toContainText(
        "We use your details only for this visit and erase them within 24 hours after it.",
      );
      await expectLegalLinks(page, line);
      await expect(line.getByRole("checkbox")).toHaveCount(0);

      await page.goto(`${base("e2e-queue")}/queue`);
      await expectLegalLinks(page, page.getByTestId("consent-line"));
    });
  }

  test("the link opens the page on the platform host, in a new tab, keeping the form", async ({
    page,
  }) => {
    await page.goto(`/r/${BOOK_SLUG}/book`);
    const link = page.getByTestId("consent-line").getByRole("link", { name: /^Privacy/ });
    await expect(link).toHaveAttribute("target", "_blank");
    const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
    await expect(popup).toHaveURL(`${SITE}/privacy`);
    await expect(popup.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  });

  test("a touch target is at least 44 px tall", async ({ page }) => {
    await page.goto(`/r/${BOOK_SLUG}/book`);
    const link = page.getByTestId("consent-line").getByRole("link", { name: /^Privacy/ });
    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
});

// Needs the Mailpit branch of the email adapter, which the app uses only when MAILPIT_URL is set (the e2e web server
// sets it). Mailpit also catches the Supabase Auth mail of the other specs, so the guest's address is unique.
test.describe("the booking email", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "one project is enough to read the mail; the booking is the same",
    );
  });
  test.afterEach(async () => {
    await cleanupReservations();
  });

  test("ends with the 24-hour promise and the privacy link", async ({ page }) => {
    const email = guestEmail("privacy");
    await clearMailTo(email);
    const slot = await firstFreeSlot(BOOK_SLUG, 2, 6);
    await bookAsGuest(page, BOOK_SLUG, slot, 2, {
      name: `${NAME} Mail`,
      phone: guestPhone().typed,
      email,
    });
    await expect(linkTitle(page)).toBeVisible();

    const mail = await mailBody(await waitForMailTo(email));
    expect(
      mail.Text.trimEnd().endsWith(
        `Your contact details are erased automatically within 24 hours after your visit.\nPrivacy: ${SITE}/privacy`,
      ),
    ).toBe(true);
    expect(mail.HTML).toContain(`<a href="${SITE}/privacy">${SITE}/privacy</a>`);
    await clearMailTo(email);
  });
});
