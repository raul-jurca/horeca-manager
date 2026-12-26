import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { emailLogin, subdomain } from "./helpers";
import { adminSignIn, tenantRows } from "./admin-support";
import { reactivateRunTenant, untilDone } from "./support/billing";
import { Cleanup } from "./support/invites";
import { createStaffTenant, loginAndUnlock, type StaffTenant } from "./support/staff";

// Spec 009 amendment 3, AC 20 (Deactivation), on desktop and on the 10" tablet (the `admin` and `admin-tablet`
// projects). The restaurant is the run's own: `createStaffTenant` builds a `run-<id>` restaurant on the Full plan with
// one owner (a real Auth user), so the owner has a /pos page and the spec needs no email. It is reactivated and
// dropped at the end, even when a test fails. Bistro, the demo tenant and the shared `e2e-*` restaurants are never
// deactivated here.
//
// The proxy caches a tenant's deactivated flag for 30 seconds (the known delay for public pages), so the public-page
// checks poll for up to 45 seconds (and those two tests are `test.slow()`, so the poll cannot outlast the test). A
// staff request meets the change at once: a refused request asks again, uncached. Inside the window a public page is
// never a 404 (issue #238): after a deactivation it is 200 (stale "active") then 503; after a reactivation it is 503
// (stale "deactivated", the proxy's rewrite answers "try again") then 200.

const DELAY = 45_000;

/** The status of a public URL, fresh each time (no cookies). */
async function publicStatus(page: Page, url: string): Promise<number> {
  return (await page.request.get(url, { maxRedirects: 0 })).status();
}

/**
 * Polls a public URL until it answers `final`. Every answer on the way must be one of `allowed`: a 404 inside the
 * proxy's cache window is the bug of issue #238 and fails at once (a poll would retry it until the timeout).
 */
async function untilStatus(page: Page, url: string, final: number, allowed: number[]) {
  const seen: number[] = [];
  const deadline = Date.now() + DELAY;
  for (;;) {
    const status = await publicStatus(page, url);
    seen.push(status);
    expect(allowed, `${url} answered ${status} (seen: ${seen.join(", ")})`).toContain(status);
    if (status === final) return;
    expect(
      Date.now(),
      `${url} still ${status} after ${DELAY} ms (seen: ${seen.join(", ")})`,
    ).toBeLessThan(deadline);
    await page.waitForTimeout(1_000);
  }
}

test.describe("deactivating a restaurant", () => {
  test.describe.configure({ mode: "serial" });

  const cleanup = new Cleanup();
  let t: StaffTenant;
  let off = "";
  let admin: Page;
  let owner: Page;
  const closers: (() => Promise<void>)[] = [];

  test.beforeAll(async ({ browser, baseURL }) => {
    t = await createStaffTenant(cleanup, "full", [
      { key: "owner", role: "owner", name: "Ana Owner" },
    ]);
    off = `${t.name} is deactivated on this platform. Contact the platform administrator.`;
    const adminContext = await browser.newContext({ baseURL });
    closers.push(() => adminContext.close());
    admin = await adminContext.newPage();
    await adminSignIn(admin);
    // The owner keeps a /pos page open for the whole spec.
    const ownerContext = await browser.newContext({ baseURL });
    closers.push(() => ownerContext.close());
    owner = await ownerContext.newPage();
    await loginAndUnlock(owner, t, "owner");
    await owner.goto(`/r/${t.slug}/pos`);
    await expect(owner.getByRole("navigation", { name: "Staff areas" })).toBeVisible();
  });
  test.afterAll(async () => {
    for (const close of closers) await close().catch(() => undefined);
    try {
      if (t) await reactivateRunTenant(t.slug);
    } finally {
      await cleanup.run();
    }
  });

  const main = () => admin.locator("main:visible");
  const details = () => `/admin/tenants/${t.id}`;

  test("the demo restaurant's page has no Deactivate button, and says why", async () => {
    await admin.goto("/admin?q=bistro");
    await admin
      .getByTestId("tenant-row-bistro")
      .getByRole("link", { name: /^Details, / })
      .click();
    await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(main().getByText("The demo restaurant cannot be deactivated.")).toBeVisible();
    await expect(main().getByRole("button", { name: "Deactivate restaurant" })).toHaveCount(0);
  });

  test("the public page works before the deactivation", async () => {
    expect(await publicStatus(admin, `/r/${t.slug}`)).toBe(200);
    // A direct visit to the internal routes of an active restaurant is a 404, forged proxy mark or not (issue #238):
    // the proxy strips the header from every incoming request.
    for (const route of ["tenant-closed", "tenant-off"]) {
      for (const headers of [{} as Record<string, string>, { "x-hm-proxy-rewrite": "1" }]) {
        const res = await admin.request.get(`/r/${t.slug}/${route}`, { headers, maxRedirects: 0 });
        expect(res.status(), `${route} ${JSON.stringify(headers)}`).toBe(404);
      }
    }
  });

  test("Deactivate asks first, shows the four counts, and keeps the restaurant's data", async () => {
    await admin.goto(details());
    const dialog = admin.getByRole("dialog");
    await untilDone(
      () => main().getByRole("button", { name: "Deactivate restaurant" }).click(),
      () => expect(dialog).toBeVisible({ timeout: 1_000 }),
    );
    await expect(dialog).toContainText(`Deactivate ${t.name}?`);
    await expect(dialog.getByTestId("impact-open_orders")).toHaveText("0");
    await expect(dialog.getByTestId("impact-upcoming_bookings")).toHaveText("0");
    await expect(dialog.getByTestId("impact-waiting_queue")).toHaveText("0");
    await expect(dialog.getByTestId("impact-active_staff")).toHaveText("1");
    await expect(dialog).toContainText("Nothing is cancelled and no message is sent");
    await dialog.getByLabel(/Reason/).fill("asked to pause");
    await dialog.getByRole("button", { name: "Yes, deactivate" }).click();
    await expect(main().getByText(/^Deactivated on /)).toBeVisible();
    await expect(main().getByRole("button", { name: "Reactivate restaurant" })).toBeVisible();
    await expect(main().getByRole("button", { name: "Deactivate restaurant" })).toHaveCount(0);
    await expect(main().getByRole("region", { name: "Activity" })).toContainText(
      "Restaurant deactivated",
    );
  });

  test("the list hides it by default and shows it, with the Deactivated pill, under the filter", async () => {
    const find = encodeURIComponent(t.slug);
    await admin.goto(`/admin?q=${find}`);
    await expect(tenantRows(admin).filter({ hasText: t.name })).toHaveCount(0);
    await admin.goto(`/admin?status=deactivated&q=${find}`);
    await expect(tenantRows(admin).filter({ hasText: t.name })).toContainText("Deactivated");
    await admin.goto(`/admin?status=all&q=${find}`);
    await expect(tenantRows(admin).filter({ hasText: t.name })).toHaveCount(1);
  });

  test("an open /pos page of the owner shows the deactivated page after the broadcast", async () => {
    // No reload by the test: the plan broadcast makes the open page refresh, and the gate answers.
    await expect(owner.getByText(off)).toBeVisible({ timeout: 30_000 });
    await expect(owner.getByRole("heading", { level: 1 })).toContainText("is deactivated");
  });

  test("the staff areas answer 403 for the owner, /manage included, and the manage cookie goes", async () => {
    for (const path of ["pos", "manage", "account"]) {
      const res = await owner.goto(`/r/${t.slug}/${path}`);
      expect(res?.status(), path).toBe(403);
      expect(res?.headers()["x-robots-tag"], path).toBe("noindex");
      await expect(owner.getByText(off)).toBeVisible();
    }
    expect((await owner.context().cookies()).some((c) => c.name === "hm_manage")).toBe(false);
  });

  test("the public page answers 503 'temporarily closed' with Retry-After, noindex and no-store", async ({
    baseURL,
    browser,
  }) => {
    test.slow(); // up to 45 s of polling for the proxy's tenant cache
    await untilStatus(admin, `/r/${t.slug}`, 503, [200, 503]);
    for (const url of [
      `/r/${t.slug}`,
      `/r/${t.slug}/menu`,
      `/r/${t.slug}/book`,
      `/r/${t.slug}/queue`,
      `/r/${t.slug}/queue/screen`,
      `${subdomain(t.slug)}/menu`,
    ]) {
      const res = await admin.request.get(url.startsWith("http") ? url : `${baseURL}${url}`);
      expect(res.status(), url).toBe(503);
      expect(res.headers()["retry-after"], url).toBe("86400");
      expect(res.headers()["x-robots-tag"], url).toMatch(/^noindex/);
      expect(res.headers()["cache-control"], url).toBe("no-store");
      expect(await res.text(), url).toContain(
        `${t.name} is temporarily closed. Online menu, booking and queue are paused.`,
      );
    }
    const guest = await browser.newContext({ baseURL });
    try {
      const page = await guest.newPage();
      const res = await page.goto(`/r/${t.slug}`);
      expect(res?.status()).toBe(503);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        `${t.name} is temporarily closed`,
      );
    } finally {
      await guest.close();
    }
  });

  test("the owner signing in is told the restaurant is deactivated, and is not signed in", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      await emailLogin(page, t.slug, t.user.owner!.email);
      await expect(page.getByRole("alert").filter({ hasText: off })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/r/${t.slug}/login`));
      // No session was made: the staff areas still answer the deactivated page, and nothing else.
      const res = await page.goto(`/r/${t.slug}/pos`);
      expect(res?.status()).toBe(403);
      await expect(page.getByText(off)).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("Reactivate brings the public page back, and the owner signs in again", async ({
    browser,
    baseURL,
  }) => {
    test.slow(); // up to 45 s of polling for the proxy's tenant cache
    await admin.goto(details());
    await untilDone(
      () => main().getByRole("button", { name: "Reactivate restaurant" }).click(),
      () =>
        expect(
          main().getByRole("status").filter({ hasText: "Restaurant reactivated." }),
        ).toBeVisible({ timeout: 3_000 }),
    );
    await expect(main().getByRole("button", { name: "Deactivate restaurant" })).toBeVisible();
    await expect(main().getByRole("region", { name: "Activity" })).toContainText(
      "Restaurant reactivated",
    );
    await untilStatus(admin, `/r/${t.slug}`, 200, [503, 200]);

    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      await emailLogin(
        page,
        t.slug,
        t.user.owner!.email,
        "path",
        new RegExp(`/r/${t.slug}/(pos|manage)`),
      );
      // The manage sessions did not come back: the owner enters the password again.
      await page.goto(`/r/${t.slug}/manage`);
      await expect(
        page.getByRole("heading", { level: 1, name: "To enter Admin, type your password" }),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
