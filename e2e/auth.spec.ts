import { expect } from "@playwright/test";
import { test } from "./support/test";
import {
  demoLogin,
  emailLogin,
  expectStatus,
  root,
  subdomain,
  unlockManage,
  MANAGE_LANDING,
} from "./helpers";

// Every test logs in on its own: Playwright gives each test a fresh browser
// context, so no cookie or state is shared between tests.

test.describe("login redirect (signed out)", () => {
  test("/r/bistro/manage -> login with next=/manage", async ({ page }) => {
    await page.goto("/r/bistro/manage");
    await expect(page).toHaveURL(/\/r\/bistro\/login\?next=%2Fmanage$/);
    await expect(page.getByRole("heading", { name: "Staff login" })).toBeVisible();
  });

  test("on the subdomain the redirect stays on the subdomain", async ({ page }) => {
    await page.goto(`${subdomain("bistro")}/manage`);
    await expect(page).toHaveURL(`${subdomain("bistro")}/login?next=%2Fmanage`);
  });
});

test.describe("protected content is never sent to unauthorized requests (issue #18)", () => {
  const PAGE_TEXT = "coming in phase 6";

  test("signed out: /manage answers 307 to login and the body has no page content", async ({
    request,
  }) => {
    const res = await request.get("/r/bistro/manage", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toMatch(/\/r\/bistro\/login\?next=%2Fmanage$/);
    expect(await res.text()).not.toContain(PAGE_TEXT);

    const follow = await request.get("/r/bistro/manage");
    expect(follow.url()).toMatch(/login\?next=%2Fmanage$/);
    expect(await follow.text()).not.toContain(PAGE_TEXT);
  });

  test("a waiter gets 403 and the body has no /manage content", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    const res = await page.request.get("/r/bistro/manage");
    expect(res.status()).toBe(403);
    expect(await res.text()).not.toContain(PAGE_TEXT);
  });

  test("encoded path variants of /manage do not bypass the gate", async ({ request }) => {
    for (const path of ["/r/bistro/%6Danage", "/r/bistro/manage/x", "/r/bistro/pos"]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(307);
    }
  });
});

test.describe("demo login", () => {
  test("manager lands on /manage, sees the role, signs out to the public page", async ({
    page,
  }) => {
    await demoLogin(page, "bistro", "manager");
    // The password gate first (spec 006 AC 2), then the area.
    await unlockManage(page, /\/r\/bistro\/manage$/);
    await expect(page.getByText("manager", { exact: true })).toBeVisible();
    await expect(page.getByText("Andrei Popa")).toBeVisible();

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/r\/bistro$/);
    await expect(page.getByRole("heading", { level: 1, name: "Bistro Central" })).toBeVisible();

    // Signed out for real: /manage bounces to login again.
    await page.goto("/r/bistro/manage");
    await expect(page).toHaveURL(/\/r\/bistro\/login\?next=%2Fmanage$/);
  });

  test("waiter is redirected to /pos", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    await expect(page).toHaveURL(/\/r\/bistro\/pos$/);
  });

  test("manager login on the subdomain lands on the subdomain /manage", async ({ page }) => {
    await demoLogin(page, "bistro", "manager", "subdomain");
    await unlockManage(page, `${subdomain("bistro")}/manage`);
    await expect(page.getByText("Andrei Popa")).toBeVisible();
  });

  test("wrong password shows an error and stays signed out", async ({ page }) => {
    await page.goto("/r/bistro/login");
    await page.getByLabel("Email").fill("manager@bistro.demo");
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /^Error/ })).toContainText(
      "Incorrect email or password",
    );
    await expect(page).toHaveURL(/\/r\/bistro\/login/);
  });

  test("email login honours ?next= (direct login URL)", async ({ page }) => {
    await page.goto("/r/bistro/login?next=%2Fmanage");
    await page.getByLabel("Email").fill("manager@bistro.demo");
    await page.getByLabel("Password").fill("Password@123!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await unlockManage(page, /\/r\/bistro\/manage$/);
  });

  test("email login after the signed-out /manage redirect lands on /manage", async ({ page }) => {
    await page.goto("/r/bistro/manage");
    await expect(page).toHaveURL(/login\?next=%2Fmanage$/);
    await page.getByLabel("Email").fill("manager@bistro.demo");
    await page.getByLabel("Password").fill("Password@123!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await unlockManage(page, /\/r\/bistro\/manage$/);
  });
});

test.describe("cross-tenant access", () => {
  test("barul-vechi staff cannot sign in on bistro (email form)", async ({ page }) => {
    await emailLogin(page, "bistro", "staff@barul-vechi.demo");
    await expect(page.getByRole("alert").filter({ hasText: /^Error/ })).toContainText(
      "not staff at Bistro Central",
    );
    await expect(page).toHaveURL(/\/r\/bistro\/login/);
    // No half-signed-in state is left behind on bistro.
    await page.goto("/r/bistro/manage");
    await expect(page).toHaveURL(/\/r\/bistro\/login\?next=%2Fmanage$/);
  });

  test("barul-vechi manager with a session at barul-vechi gets 403 on bistro /manage (path)", async ({
    page,
  }) => {
    await emailLogin(page, "barul-vechi", "manager@barul-vechi.demo", "path", MANAGE_LANDING);
    await unlockManage(page, /\/r\/barul-vechi\/manage$/);
    // Same host, so the session cookie is sent: signed in but not a member here.
    await expectStatus(page, "/r/bistro/manage", 403);
    await expect(
      page.getByRole("heading", { name: "You don't have access to this page" }),
    ).toBeVisible();
    // Its own tenant still works.
    await expectStatus(page, "/r/barul-vechi/manage", 200);
  });

  test("a barul-vechi session on its subdomain is not sent to the bistro subdomain", async ({
    page,
  }) => {
    await emailLogin(page, "barul-vechi", "manager@barul-vechi.demo", "subdomain", MANAGE_LANDING);
    await unlockManage(page, `${subdomain("barul-vechi")}/manage`);
    // Host-only cookies: bistro.localhost sees a signed-out visitor -> login, never data.
    await page.goto(`${subdomain("bistro")}/manage`);
    await expect(page).toHaveURL(`${subdomain("bistro")}/login?next=%2Fmanage`);
  });

  test("the bistro subdomain cannot be used to reach barul-vechi data by path", async ({
    page,
  }) => {
    await demoLogin(page, "bistro", "manager", "subdomain");
    await expectStatus(page, `${subdomain("bistro")}/r/barul-vechi/manage`, 404);
  });

  test("path-form bistro manager gets 403 on barul-vechi /manage", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page, /\/r\/bistro\/manage$/);
    await expectStatus(page, "/r/barul-vechi/manage", 403);
  });
});

test.describe("role gating", () => {
  test("waiter is blocked from /manage with 403 and the access-denied page", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    await expect(page).toHaveURL(/\/r\/bistro\/pos$/);
    await expectStatus(page, "/r/bistro/manage", 403);
    await expect(
      page.getByRole("heading", { name: "You don't have access to this page" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Log in as another user" })).toBeVisible();
  });

  test("waiter is blocked from /manage on the subdomain too", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter", "subdomain");
    await expectStatus(page, `${subdomain("bistro")}/manage`, 403);
    await expect(
      page.getByRole("heading", { name: "You don't have access to this page" }),
    ).toBeVisible();
  });
});

test.describe("host-only session cookies", () => {
  test("a session set on bistro.localhost is not sent to localhost/r/bistro", async ({
    page,
    context,
  }) => {
    await demoLogin(page, "bistro", "manager", "subdomain");
    await unlockManage(page, `${subdomain("bistro")}/manage`);

    const onSub = await context.cookies(subdomain("bistro"));
    expect(onSub.some((c) => c.name.startsWith("sb-"))).toBe(true);
    // Cookies are host-only: no Domain attribute widening them to the parent.
    for (const c of onSub.filter((c) => c.name.startsWith("sb-"))) {
      expect(c.domain.startsWith(".")).toBe(false);
    }
    expect((await context.cookies(root)).filter((c) => c.name.startsWith("sb-"))).toEqual([]);

    await page.goto(`${root}/r/bistro/manage`);
    await expect(page).toHaveURL(`${root}/r/bistro/login?next=%2Fmanage`);
  });

  test("a session set on localhost is not sent to bistro.localhost", async ({ page, context }) => {
    await demoLogin(page, "bistro", "manager");
    await expect(page).toHaveURL(/\/r\/bistro\/manage\/unlock$/);
    expect(
      (await context.cookies(subdomain("bistro"))).filter((c) => c.name.startsWith("sb-")),
    ).toEqual([]);
    await page.goto(`${subdomain("bistro")}/manage`);
    await expect(page).toHaveURL(`${subdomain("bistro")}/login?next=%2Fmanage`);
  });
});
