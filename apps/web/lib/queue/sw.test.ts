import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

/** Loads sw.js in a fake service worker scope and returns its listeners and the helpers it declares. */
function loadWorker(
  origin = "https://site.test",
  cacheStorage: unknown = undefined,
  fetchMock: unknown = undefined,
  onLine = true,
) {
  const code = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "sw.js"),
    "utf8",
  );
  const listeners = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const matchAll = vi.fn().mockResolvedValue([]);
  const self = {
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    registration: { showNotification },
    clients: { matchAll, openWindow, claim: vi.fn().mockResolvedValue(undefined) },
    skipWaiting: vi.fn().mockResolvedValue(undefined),
    location: { origin },
    navigator: { onLine },
  };
  const helpers = new Function(
    "self",
    "caches",
    "fetch",
    `${code}\nreturn { parsePayload: parsePayload, chooseTarget: chooseTarget, decideRequest: decideRequest, isCacheable: isCacheable };`,
  )(self, cacheStorage, fetchMock) as {
    decideRequest: (method: string, url: string, origin: string, mode: string) => string;
    isCacheable: (
      status: number,
      type: string,
      cacheControl: string | null,
      redirected?: boolean,
    ) => boolean;
    parsePayload: (data: unknown) => { title: string; options: Record<string, unknown> };
    chooseTarget: (
      url: string,
      origin: string,
      windows: string[],
    ) => { focus: string | null; open: string | null };
  };
  return { listeners, showNotification, openWindow, matchAll, helpers, self };
}

const dataOf = (json: unknown) => ({ json: () => json });

describe("sw.js", () => {
  it("handles push, notificationclick and the caching events", () => {
    const { listeners } = loadWorker();
    expect([...listeners.keys()].sort()).toEqual([
      "activate",
      "fetch",
      "install",
      "notificationclick",
      "push",
    ]);
  });

  describe("decideRequest (spec 007 AC 29)", () => {
    const origin = "https://site.test";
    const decide = (url: string, mode = "navigate", method = "GET") =>
      loadWorker().helpers.decideRequest(method, url, origin, mode);

    it.each([
      "https://site.test/_next/static/chunks/app-1a2b.js",
      "https://site.test/_next/static/media/font.woff2",
      "https://site.test/icons/icon-192.png",
      "https://site.test/offline.html",
    ])("caches the static file %s first", (url) => {
      expect(decide(url, "no-cors")).toBe("static");
    });

    it.each([
      "https://site.test/r/bistro/pos",
      "https://site.test/r/bistro/pos/tables/abc",
      "https://site.test/pos/orders",
      "https://site.test/pos",
      "https://site.test/r/bistro/manage/menu",
      "https://site.test/manage",
      "https://site.test/r/bistro/queue/0123456789abcdef0123456789abcdef",
      "https://site.test/queue/0123456789abcdef0123456789abcdef/",
    ])("falls back to /offline.html for the navigation %s", (url) => {
      expect(decide(url)).toBe("navigate");
    });

    it.each([
      ["the home page", "https://site.test/r/bistro"],
      ["the public menu", "https://site.test/r/bistro/menu"],
      ["a menu item", "https://site.test/r/bistro/menu/0123"],
      ["the subdomain menu", "https://site.test/menu"],
      ["the booking form", "https://site.test/r/bistro/book"],
      ["a booking link", "https://site.test/r/bistro/book/0123456789abcdef0123456789abcdef"],
      ["the queue join page", "https://site.test/r/bistro/queue"],
      ["the queue screen", "https://site.test/r/bistro/queue/screen"],
      ["the platform page", "https://site.test/"],
      ["the privacy page", "https://site.test/privacy"],
      [
        "the guest manifest",
        "https://site.test/r/bistro/queue/0123456789abcdef0123456789abcdef/manifest.webmanifest",
      ],
      ["the login page", "https://site.test/r/bistro/login"],
      ["a path that only starts with pos", "https://site.test/r/bistro/positions"],
      ["a path that only starts with manage", "https://site.test/r/bistro/manager"],
      ["a slug named pos", "https://site.test/r/pos/menu"],
    ])("passes %s through untouched", (_name, url) => {
      expect(decide(url)).toBe("pass");
      expect(decide(url, "cors")).toBe("pass");
    });

    it("acts on a staff page only for a navigation, never for its RSC or data requests", () => {
      expect(decide("https://site.test/r/bistro/pos?_rsc=1abc", "cors")).toBe("pass");
      expect(decide("https://site.test/r/bistro/pos/orders", "same-origin")).toBe("pass");
    });

    it("passes every non-GET request and every other origin", () => {
      expect(decide("https://site.test/r/bistro/pos", "navigate", "POST")).toBe("pass");
      expect(decide("https://site.test/_next/static/a.js", "no-cors", "POST")).toBe("pass");
      expect(decide("https://evil.test/_next/static/a.js", "no-cors")).toBe("pass");
      expect(decide("https://xyz.supabase.co/rest/v1/orders", "cors")).toBe("pass");
    });

    it("refuses encoded, dotted and doubled paths", () => {
      expect(decide("https://site.test/r/bistro/pos/%2e%2e/menu")).toBe("pass");
      expect(decide("https://site.test/_next/static/../../r/bistro/menu", "no-cors")).toBe("pass");
      expect(decide("https://site.test//r/bistro/pos")).toBe("pass");
      expect(decide("not a url")).toBe("pass");
    });
  });

  describe("isCacheable", () => {
    const { helpers } = loadWorker();
    it("stores a plain 200 of this origin", () => {
      expect(helpers.isCacheable(200, "basic", "public, max-age=31536000, immutable")).toBe(true);
      expect(helpers.isCacheable(200, "basic", null)).toBe(true);
    });
    it("never stores no-store, private, errors, redirects or cross-origin answers", () => {
      expect(helpers.isCacheable(200, "basic", "no-store")).toBe(false);
      expect(helpers.isCacheable(200, "basic", "private, no-store")).toBe(false);
      expect(helpers.isCacheable(200, "basic", "private")).toBe(false);
      expect(helpers.isCacheable(503, "basic", "no-store")).toBe(false);
      expect(helpers.isCacheable(503, "basic", null)).toBe(false);
      expect(helpers.isCacheable(404, "basic", null)).toBe(false);
      expect(helpers.isCacheable(304, "basic", null)).toBe(false);
      expect(helpers.isCacheable(200, "opaque", null)).toBe(false);
      expect(helpers.isCacheable(200, "cors", null)).toBe(false);
      // a followed redirect is a 200 of some other page
      expect(helpers.isCacheable(200, "basic", null, true)).toBe(false);
      expect(helpers.isCacheable(200, "basic", null, false)).toBe(true);
    });
  });

  describe("fetch handler", () => {
    function fakeCaches(initial: Record<string, Response> = {}) {
      const store = new Map<string, Response>(Object.entries(initial));
      const cache = {
        match: vi.fn(async (req: { url: string } | string) => {
          const hit = store.get(typeof req === "string" ? req : new URL(req.url).pathname);
          return hit?.clone();
        }),
        put: vi.fn(async (req: { url: string }, res: Response) => {
          store.set(new URL(req.url).pathname, res);
        }),
        add: vi.fn(async () => undefined),
        keys: vi.fn(async () =>
          [...store.keys()].map((path) => ({ url: `https://site.test${path}` })),
        ),
        delete: vi.fn(async (req: { url: string }) => store.delete(new URL(req.url).pathname)),
      };
      return { cache, store, open: vi.fn(async () => cache), keys: vi.fn(async () => []) };
    }
    function dispatch(w: ReturnType<typeof loadWorker>, url: string, mode: string, method = "GET") {
      const respondWith = vi.fn();
      w.listeners.get("fetch")!({ request: { url, mode, method }, respondWith });
      return respondWith;
    }

    it("does not call respondWith for a public page", () => {
      const fetchMock = vi.fn();
      const c = fakeCaches();
      const w = loadWorker("https://site.test", c, fetchMock);
      expect(dispatch(w, "https://site.test/r/bistro/menu", "navigate")).not.toHaveBeenCalled();
      expect(dispatch(w, "https://site.test/r/bistro", "navigate")).not.toHaveBeenCalled();
      expect(
        dispatch(w, "https://site.test/r/bistro/pos", "navigate", "POST"),
      ).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(c.open).not.toHaveBeenCalled();
    });

    it("stores a static file once and serves it from the cache the second time", async () => {
      const fetchMock = vi.fn(
        async () =>
          new Response("js", { status: 200, headers: { "cache-control": "public, immutable" } }),
      );
      const c = fakeCaches();
      const w = loadWorker("https://site.test", c, fetchMock);
      const url = "https://site.test/_next/static/chunks/a.js";
      // `Response.type` is "default" for a constructed Response: mark it basic as a real fetch would
      fetchMock.mockImplementation(async () => {
        const r = new Response("js", {
          status: 200,
          headers: { "cache-control": "public, immutable" },
        });
        Object.defineProperty(r, "type", { value: "basic" });
        return r;
      });
      const first = dispatch(w, url, "no-cors");
      expect(await first.mock.calls[0]![0]).toBeInstanceOf(Response);
      expect(c.cache.put).toHaveBeenCalledTimes(1);
      const second = dispatch(w, url, "no-cors");
      expect(await (await second.mock.calls[0]![0]).text()).toBe("js");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("trims the oldest static files past 300 entries, but never the offline page (spec 007 AC 29)", async () => {
      const initial: Record<string, Response> = { "/offline.html": new Response("offline") };
      for (let i = 0; i < 300; i++) initial[`/_next/static/chunks/old${i}.js`] = new Response("x");
      const c = fakeCaches(initial);
      const fetchMock = vi.fn(async () => {
        const r = new Response("js", { status: 200 });
        Object.defineProperty(r, "type", { value: "basic" });
        return r;
      });
      const w = loadWorker("https://site.test", c, fetchMock);
      const respond = dispatch(w, "https://site.test/_next/static/chunks/new.js", "no-cors");
      await respond.mock.calls[0]![0];
      expect(c.store.size).toBe(300);
      expect(c.store.has("/offline.html")).toBe(true);
      expect(c.store.has("/_next/static/chunks/new.js")).toBe(true);
      expect(c.store.has("/_next/static/chunks/old0.js")).toBe(false);
      expect(c.store.has("/_next/static/chunks/old1.js")).toBe(false);
      expect(c.store.has("/_next/static/chunks/old2.js")).toBe(true);
    });

    it("does not store a no-store answer", async () => {
      const fetchMock = vi.fn(async () => {
        const r = new Response("closed", { status: 200, headers: { "cache-control": "no-store" } });
        Object.defineProperty(r, "type", { value: "basic" });
        return r;
      });
      const c = fakeCaches();
      const w = loadWorker("https://site.test", c, fetchMock);
      const respond = dispatch(w, "https://site.test/_next/static/chunks/b.js", "no-cors");
      await respond.mock.calls[0]![0];
      expect(c.cache.put).not.toHaveBeenCalled();
    });

    it("answers a staff navigation with /offline.html only while the browser is offline, never by re-fetching it", async () => {
      const c = fakeCaches({ "/offline.html": new Response("<h1>offline</h1>") });
      const fetchMock = vi.fn();
      const offline = loadWorker("https://site.test", c, fetchMock, false);
      const respond = dispatch(offline, "https://site.test/r/bistro/pos", "navigate");
      expect(await (await respond.mock.calls[0]![0]).text()).toBe("<h1>offline</h1>");

      // online: no respondWith at all. A page load the worker re-issued would lose Sec-Fetch-Mode: navigate and
      // Sec-Fetch-Dest: document, and the proxy would stop revoking the /manage token on a full page load.
      const online = loadWorker("https://site.test", c, fetchMock, true);
      for (const path of ["/r/bistro/pos", "/r/bistro/manage", "/r/bistro/pos/tables/x"]) {
        expect(dispatch(online, `https://site.test${path}`, "navigate")).not.toHaveBeenCalled();
      }
      expect(fetchMock).not.toHaveBeenCalled();
      expect(c.cache.put).not.toHaveBeenCalled();
    });

    it("drops the caches of an older version on activate and claims the page", async () => {
      const del = vi.fn().mockResolvedValue(true);
      const c = {
        keys: vi.fn().mockResolvedValue(["hm-static-v0", "hm-static-v1", "other-app"]),
        delete: del,
        open: vi.fn(),
      };
      const w = loadWorker("https://site.test", c, vi.fn());
      let wait: Promise<unknown> = Promise.resolve();
      w.listeners.get("activate")!({ waitUntil: (p: Promise<unknown>) => (wait = p) });
      await wait;
      expect(del).toHaveBeenCalledTimes(1);
      expect(del).toHaveBeenCalledWith("hm-static-v0");
      expect(w.self.clients.claim).toHaveBeenCalled();
    });

    it("precaches the offline page and skips waiting on install", async () => {
      const c = fakeCaches();
      const w = loadWorker("https://site.test", c, vi.fn());
      let wait: Promise<unknown> = Promise.resolve();
      w.listeners.get("install")!({ waitUntil: (p: Promise<unknown>) => (wait = p) });
      await wait;
      expect(c.cache.add).toHaveBeenCalledWith("/offline.html");
      expect(w.self.skipWaiting).toHaveBeenCalled();
    });
  });

  describe("push", () => {
    it("shows the title, body and url of the payload", async () => {
      const { listeners, showNotification } = loadWorker();
      const waitUntil = vi.fn();
      listeners.get("push")!({
        data: dataOf({
          title: "Your table at Bistro is ready",
          body: "Table 12.",
          url: "/r/b/queue",
        }),
        waitUntil,
      });
      expect(showNotification).toHaveBeenCalledWith("Your table at Bistro is ready", {
        body: "Table 12.",
        data: { url: "/r/b/queue" },
        tag: "queue-called",
      });
      expect(waitUntil).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["no data", null],
      ["a payload that is not an object", dataOf("text")],
      ["a null payload", dataOf(null)],
      ["a non-string title", dataOf({ title: 7, body: 1, url: {} })],
    ])("falls back to a generic notification for %s", (_n, data) => {
      const { helpers } = loadWorker();
      const shown = helpers.parsePayload(data);
      expect(shown.title).toBe("Your table is ready");
      expect(shown.options.data).toEqual({ url: "" });
    });

    it("survives invalid JSON", () => {
      const { helpers } = loadWorker();
      const bad = {
        json: () => {
          throw new SyntaxError("x");
        },
      };
      expect(helpers.parsePayload(bad).title).toBe("Your table is ready");
    });

    it("caps long text", () => {
      const { helpers } = loadWorker();
      const shown = helpers.parsePayload(dataOf({ title: "t".repeat(999), body: "b".repeat(999) }));
      expect(shown.title).toHaveLength(200);
      expect(shown.options.body).toHaveLength(300);
    });
  });

  describe("chooseTarget", () => {
    const origin = "https://site.test";
    it("opens a same-origin url", () => {
      const { helpers } = loadWorker();
      expect(helpers.chooseTarget("https://site.test/r/b/queue", origin, [])).toEqual({
        focus: null,
        open: "https://site.test/r/b/queue",
      });
      expect(helpers.chooseTarget("/r/b/queue", origin, [])).toEqual({
        focus: null,
        open: "https://site.test/r/b/queue",
      });
    });
    it("never opens another origin, or a non-http scheme: it falls back to its own home", () => {
      const { helpers } = loadWorker();
      for (const url of [
        "https://evil.example.com/x",
        "//evil.example.com/x",
        "javascript:alert(1)",
        "https://site.test.evil.com/",
        "https://site.test@evil.com/",
        "",
      ]) {
        expect(helpers.chooseTarget(url, origin, [])).toEqual({
          focus: null,
          open: "https://site.test/",
        });
      }
    });
    it("focuses an open queue page of this origin instead of opening another", () => {
      const { helpers } = loadWorker();
      const live = "https://site.test/r/b/queue/0123456789abcdef0123456789abcdef";
      expect(
        helpers.chooseTarget("https://site.test/r/b/queue", origin, [
          "https://site.test/r/b/menu",
          live,
        ]),
      ).toEqual({ focus: live, open: null });
    });
    it("does not focus another restaurant's queue page", () => {
      const { helpers } = loadWorker();
      expect(
        helpers.chooseTarget("/r/b/queue", origin, ["https://site.test/r/other/queue/abc"]),
      ).toEqual({ focus: null, open: "https://site.test/r/b/queue" });
    });
    it("does not focus a queue-looking page on another origin", () => {
      const { helpers } = loadWorker();
      expect(
        helpers.chooseTarget("https://site.test/r/b/queue", origin, ["https://evil.test/queue/x"]),
      ).toEqual({ focus: null, open: "https://site.test/r/b/queue" });
    });
  });

  describe("notificationclick", () => {
    function click(url: unknown, windows: { url: string; focus: () => unknown }[]) {
      const w = loadWorker();
      w.matchAll.mockResolvedValue(windows);
      const close = vi.fn();
      let wait: Promise<unknown> = Promise.resolve();
      w.listeners.get("notificationclick")!({
        notification: { close, data: { url } },
        waitUntil: (p: Promise<unknown>) => (wait = p),
      });
      return { ...w, close, done: () => wait };
    }

    it("closes the notification and opens the payload url when no page is open", async () => {
      const t = click("https://site.test/r/b/queue", []);
      await t.done();
      expect(t.close).toHaveBeenCalled();
      expect(t.openWindow).toHaveBeenCalledWith("https://site.test/r/b/queue");
      expect(t.matchAll).toHaveBeenCalledWith({ type: "window", includeUncontrolled: true });
    });
    it("focuses an open live page", async () => {
      const focus = vi.fn();
      const t = click("https://site.test/r/b/queue", [
        { url: "https://site.test/r/b/queue/0123456789abcdef0123456789abcdef", focus },
      ]);
      await t.done();
      expect(focus).toHaveBeenCalled();
      expect(t.openWindow).not.toHaveBeenCalled();
    });
    it("refuses a cross-origin url", async () => {
      const t = click("https://evil.example.com/phish", []);
      await t.done();
      expect(t.openWindow).toHaveBeenCalledWith("https://site.test/");
      expect(t.openWindow).not.toHaveBeenCalledWith(expect.stringContaining("evil"));
    });
    it("copes with missing notification data", async () => {
      const w = loadWorker();
      let wait: Promise<unknown> = Promise.resolve();
      w.listeners.get("notificationclick")!({
        notification: { close: vi.fn(), data: undefined },
        waitUntil: (p: Promise<unknown>) => (wait = p),
      });
      await wait;
      expect(w.openWindow).toHaveBeenCalledWith("https://site.test/");
    });
  });
});
