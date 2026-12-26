import { expect, type BrowserContext, type Page } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, unlockManage, MANAGE_UNLOCK_TITLE, PORT } from "./helpers";

// Spec 006 AC 3 and decision U16: what revokes the manage token and what must not. Production builds strip
// Next's prefetch headers, so the proxy revokes only on a top-level document navigation; client-side exits are
// revoked by `ManageExit`, and a closed page is shortened by the pagehide beacon.
const COOKIE = "hm_manage";
const hasToken = async (context: BrowserContext) =>
  (await context.cookies()).some((c) => c.name === COOKIE && c.value !== "");
const tokenValue = async (context: BrowserContext) =>
  (await context.cookies()).find((c) => c.name === COOKIE)?.value;
/** How long ago the token was last used, from its (unsigned-readable) payload. */
const tokenIdleMs = async (context: BrowserContext) => {
  const value = await tokenValue(context);
  if (!value) return null;
  const payload = JSON.parse(Buffer.from(value.split(".")[0] ?? "", "base64url").toString("utf8"));
  return Date.now() - Number(payload.last);
};
const unlocked = async (page: Page) => {
  await page.goto("/r/bistro/manage");
  await page.getByRole("button", { name: "Close now" }).waitFor();
};

test.describe("/manage token revocation", () => {
  test.beforeEach(async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page, /\/r\/bistro\/manage$/);
    expect(await hasToken(page.context())).toBe(true);
  });

  test("a login lands on the unlock form under its own URL", async ({ page, context }) => {
    await context.clearCookies();
    await page.goto("/r/bistro/login");
    await page.getByRole("button", { name: "Log in as manager" }).click();
    await expect(page).toHaveURL(/\/r\/bistro\/manage\/unlock$/);
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
  });

  test("router fetches of /pos pages (prefetch, RSC) keep the token", async ({ page }) => {
    await page.waitForLoadState("networkidle");
    // What a prefetch and a client navigation send: a fetch with the RSC header. In production Next's own
    // prefetch headers are gone by the time the proxy runs, so this is all the proxy can see.
    const statuses = await page.evaluate(async () => {
      const out: number[] = [];
      for (const path of ["/r/bistro/pos", "/r/bistro/pos/queue", "/r/bistro/account"]) {
        const res = await fetch(path, { headers: { rsc: "1", "next-router-prefetch": "1" } });
        out.push(res.status);
        const res2 = await fetch(path, { headers: { rsc: "1" } });
        out.push(res2.status);
      }
      return out;
    });
    expect(statuses.every((s) => s < 500)).toBe(true);
    expect(await hasToken(page.context())).toBe(true);
    // And the Admin is still open after a reload.
    await unlocked(page);
  });

  test("a browser prefetch of a staff page (not a top-level navigation) keeps the token", async ({
    page,
    context,
  }) => {
    // Sent from outside the page (the API request shares the cookie jar), so a wrong revoke would show in
    // `hasToken`. Two shapes: Chromium's <link rel=prefetch> (navigate mode, `empty` destination, `Purpose`),
    // and a speculation-rules prefetch (navigate mode AND `document` destination, told apart only by
    // `Sec-Purpose: prefetch`).
    const prefetches: Record<string, string>[] = [
      { "sec-fetch-dest": "empty", purpose: "prefetch" },
      { "sec-fetch-dest": "document", "sec-purpose": "prefetch" },
      { "sec-fetch-dest": "document", "sec-purpose": "prefetch;prerender" },
    ];
    for (const extra of prefetches) {
      for (const path of ["/r/bistro/pos", "/r/bistro/account"]) {
        const res = await context.request.get(path, {
          headers: { "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin", ...extra },
          maxRedirects: 0,
        });
        expect(res.status(), path).toBeLessThan(500);
        expect(await hasToken(context), `${path} ${JSON.stringify(extra)}`).toBe(true);
      }
    }
    await unlocked(page);
    // Control: the same request as a real top-level document navigation does revoke.
    await context.request.get("/r/bistro/pos", {
      headers: {
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
        "sec-fetch-site": "same-origin",
        "sec-fetch-user": "?1",
      },
      maxRedirects: 0,
    });
    expect(await hasToken(context)).toBe(false);
  });

  test("the manage cookie is SameSite=Strict (L6)", async ({ context }) => {
    const cookie = (await context.cookies()).find((c) => c.name === COOKIE);
    expect(cookie?.sameSite).toBe("Strict");
    expect(cookie?.httpOnly).toBe(true);
  });

  test("Back after leaving /manage by a client link lands on the unlock form, not cached content (M1)", async ({
    page,
    context,
  }) => {
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("navigation", { name: "Admin" })
      .getByRole("link", { name: /Queue settings/ })
      .click();
    await expect(page).toHaveURL(/\/r\/bistro\/pos\/queue$/);
    await expect.poll(() => hasToken(context)).toBe(false);
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
    await expect(page).toHaveURL(/\/r\/bistro\/manage\/unlock/);
    await expect(page.getByRole("button", { name: "Close now" })).toHaveCount(0);
  });

  test("an unlocked /manage document is not stored (no-store)", async ({ page }) => {
    const res = await page.goto("/r/bistro/manage");
    const cacheControl = res?.headers()["cache-control"] ?? "";
    expect(cacheControl).toContain("no-store");
    // Nothing that would let a cache keep it.
    expect(cacheControl).not.toMatch(/\bpublic\b|s-maxage|max-age=[1-9]/);
  });

  test("staff areas cannot be framed, in path and subdomain form (L5)", async ({ page }) => {
    const want = { "content-security-policy": "frame-ancestors 'none'", "x-frame-options": "DENY" };
    for (const [path, host] of [
      ["/r/bistro/manage/unlock", undefined],
      ["/r/bistro/pos", undefined],
      ["/r/bistro/account", undefined],
      ["/r/bistro/login", undefined],
      ["/forgot-password", undefined],
      ["/auth/%72eset", undefined],
      ["/r/bistro/%6Danage/unlock", undefined],
      ["/manage/unlock", "bistro.localhost"],
      ["/pos", "bistro.localhost"],
    ] as const) {
      const res = await page.request.get(path, {
        maxRedirects: 0,
        ...(host ? { headers: { host: `${host}:${PORT}` } } : {}),
      });
      for (const [name, value] of Object.entries(want)) {
        expect(res.headers()[name], `${path} ${host ?? ""} ${name}`).toBe(value);
      }
    }
    const pub = await page.request.get("/r/bistro", { maxRedirects: 0 });
    expect(pub.headers()["x-frame-options"]).toBeUndefined();
  });

  test("a client-side navigation to /pos clears the token", async ({ page, context }) => {
    await page
      .getByRole("navigation", { name: "Admin" })
      .getByRole("link", { name: /Queue settings/ })
      .click();
    await expect(page).toHaveURL(/\/r\/bistro\/pos\/queue$/);
    await expect.poll(() => hasToken(context)).toBe(false);
    // The /pos header links to /manage: its (production) prefetches must not bring the token back.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(3_000);
    expect(await hasToken(context)).toBe(false);
    await page.goto("/r/bistro/manage");
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
  });

  test("client-side moves inside /manage keep sliding the token", async ({ page, context }) => {
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("navigation", { name: "Admin" })
      .getByRole("link", { name: "QR code" })
      .click();
    await expect(page).toHaveURL(/\/r\/bistro\/manage\/qr$/);
    await expect.poll(() => tokenIdleMs(context)).toBeLessThan(5_000);
  });

  test("a full page load of /pos clears the token", async ({ page, context }) => {
    await page.goto("/r/bistro/pos");
    await expect.poll(() => hasToken(context)).toBe(false);
    await page.goto("/r/bistro/manage");
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
  });

  test("a full page load of /account clears the token", async ({ page, context }) => {
    await page.goto("/r/bistro/account");
    await expect.poll(() => hasToken(context)).toBe(false);
  });

  test("a reload and a full load of another /manage page keep it (the pagehide beacon only shortens, the new page slides it back)", async ({
    page,
    context,
  }) => {
    await page.reload();
    await page.getByRole("button", { name: "Close now" }).waitFor();
    // The old page's beacon shortened the fresh token; the new page's "stay" call slid it back.
    await expect.poll(() => tokenIdleMs(context)).toBeLessThan(60_000);
    await page.goto("/r/bistro/manage/qr");
    await expect.poll(() => tokenIdleMs(context)).toBeLessThan(60_000);
    await expect(
      page.getByRole("heading", { level: 1, name: "QR code for the menu" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "QR code for the menu" }),
    ).toBeVisible();
  });

  test("the beacon route refuses a cross-site caller and shortens for a same-origin one", async ({
    page,
    context,
  }) => {
    test.setTimeout(75_000);
    const refused = await page.request.post("/api/manage/leave", {
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(refused.status()).toBe(403);
    await unlocked(page);
    // The page's own "stay" call (on mount) must be done, or it would slide the token after the beacon below.
    await page.waitForLoadState("networkidle");
    const ok = await page.evaluate(
      async () => (await fetch("/api/manage/leave", { method: "POST" })).status,
    );
    expect(ok).toBe(204);
    expect(await hasToken(context)).toBe(true);
    // The beacon re-signed the token to a few seconds from lapsing.
    expect(await tokenIdleMs(context)).toBeGreaterThan(500_000);
    // Within a few seconds of the beacon the token is gone.
    await page.waitForTimeout(21_000);
    await page.goto("/r/bistro/manage");
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
  });
});
