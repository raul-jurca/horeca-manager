/// <reference lib="dom" />
// The browser-side callbacks below (page.evaluate) use DOM types; the rest of e2e/ does not need them.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { devices, expect } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, subdomain } from "./helpers";
import { SLUG, anonClient, groupName, insertEntry } from "./queue-support";

// Spec 007 AC 26 to 29, part F: the manifests, the service worker and the iPhone hint. The worker is registered in
// production builds only, so the browser tests run in CI mode (`next build && next start`), as the loading-states spec does.

const tokens = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../docs/design/tokens.json"), "utf8"),
) as { color: { tokens: { name: string; value: { light: string } }[] } };
const light = (name: string) => tokens.color.tokens.find((t) => t.name === name)!.value.light;

test.describe("staff manifest", () => {
  test("names the app and starts at the POS, on the path form", async ({ request }) => {
    const res = await request.get("/r/bistro/manifest.webmanifest");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/manifest+json");
    const m = await res.json();
    expect(m).toMatchObject({
      start_url: "/r/bistro/pos",
      scope: "/r/bistro/",
      display: "standalone",
      theme_color: light("brand"),
      background_color: light("surface"),
    });
    expect(m.name).toMatch(/ · Staff$/);
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    expect(m.name.startsWith(m.short_name)).toBe(true);
    const sizes = m.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`);
    expect(sizes).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
    for (const icon of m.icons as { src: string }[]) {
      const png = await request.get(icon.src);
      expect(png.status(), icon.src).toBe(200);
      expect(png.headers()["content-type"]).toBe("image/png");
    }
  });

  test("is relative to the host that served it, on the subdomain form", async ({ request }) => {
    const res = await request.get(`${subdomain("bistro")}/manifest.webmanifest`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({
      start_url: "/pos",
      scope: "/",
      display: "standalone",
    });
  });

  test("answers 404 for an unknown restaurant", async ({ request }) => {
    expect((await request.get("/r/no-such-place/manifest.webmanifest")).status()).toBe(404);
  });

  test("is linked from the POS and the offline page is served as a static file", async ({
    page,
    request,
  }) => {
    await demoLogin(page, "bistro", "waiter");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/r/bistro/manifest.webmanifest",
    );
    const offline = await request.get("/offline.html");
    expect(offline.status()).toBe(200);
    expect(await offline.text()).toContain(
      "You're offline. Open orders saved on this device are sent when the connection is back.",
    );
  });
});

test.describe("guest manifest", () => {
  test("returns 404, not cached, for an unknown token", async ({ request }) => {
    const res = await request.get(`/r/${SLUG}/queue/${"0".repeat(32)}/manifest.webmanifest`);
    expect(res.status()).toBe(404);
    expect(res.headers()["cache-control"]).toContain("no-store");
  });

  test("is served for a waiting place, links the live page, and is 404 once the place has ended", async ({
    request,
  }) => {
    const { token } = await insertEntry({ slug: SLUG, name: groupName("Pwa") });
    const url = `/r/${SLUG}/queue/${token}/manifest.webmanifest`;
    const res = await request.get(url);
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["x-robots-tag"]).toContain("noindex");
    expect(await res.json()).toMatchObject({
      start_url: `/r/${SLUG}/queue/${token}`,
      display: "standalone",
    });

    const left = await anonClient().rpc("queue_leave", { p_slug: SLUG, p_token: token });
    expect(left.error).toBeNull();
    expect((await request.get(url)).status()).toBe(404);
  });
});

test.describe("service worker", () => {
  test.skip(!process.env.CI, "The worker is registered by production builds only (run with CI=1).");

  test("is registered on /pos and shows /offline.html when a staff page cannot load", async ({
    page,
    context,
  }) => {
    await demoLogin(page, "bistro", "waiter");
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(new URL(scope).pathname).toBe("/");
    const worker = await page.evaluate(
      async () => (await navigator.serviceWorker.ready).active?.scriptURL ?? "",
    );
    expect(new URL(worker).pathname).toBe("/sw.js");

    // the precache holds the offline page before the device goes offline
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const names = await caches.keys();
          const hits = await Promise.all(
            names.map(
              async (n) => (await (await caches.open(n)).match("/offline.html")) !== undefined,
            ),
          );
          return hits.some(Boolean);
        }),
      )
      .toBe(true);

    await context.setOffline(true);
    await page.goto("/r/bistro/pos/orders").catch(() => undefined);
    await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
    await expect(
      page.getByText("Open orders saved on this device are sent when the connection is back."),
    ).toBeVisible();

    // a public page is not the worker's: the browser's own error, never the offline page
    await expect(page.goto("/r/bistro/menu")).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
    await context.setOffline(false);
    await page.goto("/r/bistro/pos");

    // nothing but static files was stored
    const stored = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const req of await (await caches.open(name)).keys())
          urls.push(new URL(req.url).pathname);
      }
      return urls;
    });
    expect(stored.length).toBeGreaterThan(0);
    for (const path of stored)
      expect(path, path).toMatch(/^\/(_next\/static\/|icons\/|offline\.html$)/);
  });
});

test.describe("iPhone", () => {
  // A real Safari engine is not needed: the page reads the user agent, the touch screen and the viewport.
  const iPhone = { ...devices["iPhone 13"] } as Partial<(typeof devices)[string]>;
  delete iPhone.defaultBrowserType;
  test.use(iPhone);

  test("the live page links its manifest and keeps today's advice when the server has no push keys", async ({
    page,
  }) => {
    test.skip(
      !!process.env.VAPID_PUBLIC_KEY,
      "A server with push keys shows the install hint instead.",
    );
    const { token } = await insertEntry({ slug: SLUG, name: groupName("Iph") });
    try {
      await page.goto(`/r/${SLUG}/queue/${token}`);
      await expect(page.getByTestId("position")).toBeVisible();
      await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
        "href",
        `/r/${SLUG}/queue/${token}/manifest.webmanifest`,
      );
      await expect(page.getByText("Keep this page open, we'll show it here")).toBeVisible();
      await expect(page.getByTestId("iphone-install-hint")).toHaveCount(0);
    } finally {
      await anonClient().rpc("queue_leave", { p_slug: SLUG, p_token: token });
    }
  });

  // Needs a server with the three VAPID variables (CI sets none, and queue.guest.spec asserts there are none), so it runs
  // only when they are exported for the run: `VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… VAPID_SUBJECT=… pnpm test:e2e pwa`.
  test("tells how to install instead of offering Notify me, until the page runs standalone", async ({
    page,
  }) => {
    test.skip(
      !process.env.VAPID_PUBLIC_KEY,
      "Needs VAPID keys on the server (see the comment above).",
    );
    const { token } = await insertEntry({ slug: SLUG, name: groupName("Iph") });
    try {
      await page.goto(`/r/${SLUG}/queue/${token}`);
      await expect(page.getByTestId("iphone-install-hint")).toHaveText(
        "To get a notification on iPhone, tap Share, then Add to Home Screen, and open this page from there.",
      );
      await expect(page.getByRole("button", { name: "Notify me when it's my turn" })).toHaveCount(
        0,
      );
    } finally {
      await anonClient().rpc("queue_leave", { p_slug: SLUG, p_token: token });
    }
  });
});
