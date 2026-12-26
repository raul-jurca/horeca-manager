import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

/** Loads sw.js in a fake service worker scope and returns its listeners and the helpers it declares. */
function loadWorker(origin = "https://site.test") {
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
    clients: { matchAll, openWindow },
    location: { origin },
  };
  const helpers = new Function(
    "self",
    `${code}\nreturn { parsePayload: parsePayload, chooseTarget: chooseTarget };`,
  )(self) as {
    parsePayload: (data: unknown) => { title: string; options: Record<string, unknown> };
    chooseTarget: (
      url: string,
      origin: string,
      windows: string[],
    ) => { focus: string | null; open: string | null };
  };
  return { listeners, showNotification, openWindow, matchAll, helpers };
}

const dataOf = (json: unknown) => ({ json: () => json });

describe("sw.js", () => {
  it("handles only push and notificationclick", () => {
    const { listeners } = loadWorker();
    expect([...listeners.keys()].sort()).toEqual(["notificationclick", "push"]);
  });

  // Spec 009 amendment 3, AC 10: the 503 "temporarily closed" page of a deactivated restaurant must not be cached by the
  // service worker. It has no fetch listener and never touches the Cache API, so no response is stored; whoever adds a
  // fetch handler later has to keep non-2xx answers out of the cache and update this test.
  it("has no fetch handler and uses no cache, so a 503 is never stored", () => {
    const { listeners } = loadWorker();
    expect(listeners.has("fetch")).toBe(false);
    const code = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "sw.js"),
      "utf8",
    );
    expect(code).not.toMatch(/\bcaches\b|\bCache\b|cache\.put|cache\.add/);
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
