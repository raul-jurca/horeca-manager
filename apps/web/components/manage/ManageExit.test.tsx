// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  pathname: "/manage",
  manageRevoke: vi.fn<(...a: unknown[]) => Promise<Response>>(
    async () => new Response(null, { status: 204 }),
  ),
  replace: vi.fn(),
  router: null as unknown as { replace: (u: string) => void },
}));
m.router = { replace: m.replace };

vi.mock("next/navigation", () => ({
  usePathname: () => window.location.pathname,
  useRouter: () => m.router,
}));

import {
  ManageExit,
  MANAGE_LEAVE_BEACON,
  MANAGE_REVOKE_URL,
  MANAGE_STAY_TIMEOUT_MS,
  MANAGE_STAY_URL,
} from "./ManageExit";

const revokes = () =>
  m.manageRevoke.mock.calls.filter((c) => (c as unknown[])[0] === MANAGE_REVOKE_URL);
const at = (path: string) => window.history.pushState({}, "", path);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  m.manageRevoke.mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", m.manageRevoke);
  Object.defineProperty(navigator, "sendBeacon", { value: vi.fn(() => true), configurable: true });
});
afterEach(() => {
  cleanup(); // unmount while the fake timers are still installed, so no stray revoke outlives the test
  vi.useRealTimers();
  at("/");
});

describe("ManageExit", () => {
  it("revokes after unmount when the address is outside /manage (path form)", async () => {
    at("/r/bistro/manage/qr");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    at("/r/bistro/pos");
    unmount();
    expect(revokes()).toHaveLength(0); // not before the tick
    await vi.advanceTimersByTimeAsync(100);
    expect(revokes()).toHaveLength(1);
    expect(m.manageRevoke).toHaveBeenCalledWith(
      MANAGE_REVOKE_URL,
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("revokes on the subdomain form, for /account too", async () => {
    at("/manage");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    at("/account");
    unmount();
    await vi.advanceTimersByTimeAsync(100);
    expect(revokes()).toHaveLength(1);
  });

  it("does not revoke when the address is still under /manage (Strict Mode remount, unlock page)", () => {
    for (const path of [
      "/manage/qr",
      "/manage/unlock",
      "/r/bistro/manage",
      "/r/bistro/manage/unlock",
    ]) {
      at(path);
      const { unmount } = render(<ManageExit tenantSlug="bistro" />);
      unmount();
      vi.advanceTimersByTime(100);
    }
    expect(revokes()).toHaveLength(0);
  });

  it("does not treat another tenant's or a look-alike path as /manage", async () => {
    at("/r/other/manage");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    unmount();
    await vi.advanceTimersByTimeAsync(100);
    expect(revokes()).toHaveLength(1);
  });

  it("sends the beacon on pagehide, and stops listening after unmount", () => {
    at("/manage");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    window.dispatchEvent(new Event("pagehide"));
    expect(navigator.sendBeacon).toHaveBeenCalledWith(MANAGE_LEAVE_BEACON);
    unmount();
    vi.advanceTimersByTime(100);
    window.dispatchEvent(new Event("pagehide"));
    expect(navigator.sendBeacon).toHaveBeenCalledTimes(1);
  });

  it("tells the server the page is on screen as soon as it mounts (undoes the old page's beacon)", () => {
    at("/manage");
    render(<ManageExit tenantSlug="bistro" />);
    expect(m.manageRevoke).toHaveBeenCalledWith(
      `${MANAGE_STAY_URL}?tenant=bistro`,
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("slides again on every move inside /manage (the proxy does not slide on client navigations)", () => {
    at("/manage");
    const { rerender } = render(<ManageExit tenantSlug="bistro" />);
    const stays = () =>
      m.manageRevoke.mock.calls.filter((c) =>
        String((c as unknown[])[0]).startsWith(MANAGE_STAY_URL),
      );
    expect(stays()).toHaveLength(1);
    at("/manage/qr");
    rerender(<ManageExit tenantSlug="bistro" />);
    expect(stays()).toHaveLength(2);
    rerender(<ManageExit tenantSlug="bistro" />); // same path: nothing new
    expect(stays()).toHaveLength(2);
  });

  const stays = () =>
    m.manageRevoke.mock.calls.filter((c) =>
      String((c as unknown[])[0]).startsWith(MANAGE_STAY_URL),
    );
  const flush = () => vi.advanceTimersByTimeAsync(0);

  it("M1: a 401 from stay replaces the page with the unlock page, next included", async () => {
    m.manageRevoke.mockImplementation(async () => new Response(null, { status: 401 }));
    at("/r/bistro/manage/qr");
    render(<ManageExit tenantSlug="bistro" />);
    await flush();
    expect(m.replace).toHaveBeenCalledWith("/r/bistro/manage/unlock?next=%2Fmanage%2Fqr");
  });

  it("a 204 from stay leaves the page alone", async () => {
    at("/manage/qr");
    render(<ManageExit tenantSlug="bistro" />);
    await flush();
    expect(m.replace).not.toHaveBeenCalled();
  });

  it("a 401 that arrives after the user already left /manage does not bounce them", async () => {
    let answer: (r: Response) => void = () => {};
    m.manageRevoke.mockImplementation(() => new Promise<Response>((r) => (answer = r)));
    at("/manage/qr");
    render(<ManageExit tenantSlug="bistro" />);
    at("/pos");
    answer(new Response(null, { status: 401 }));
    await flush();
    expect(m.replace).not.toHaveBeenCalled();
  });

  it("M1: a page restored from the back/forward cache asks again; a normal pageshow does not", async () => {
    at("/manage");
    render(<ManageExit tenantSlug="bistro" />);
    expect(stays()).toHaveLength(1);
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));
    expect(stays()).toHaveLength(1);
    m.manageRevoke.mockImplementation(async () => new Response(null, { status: 401 }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(stays()).toHaveLength(2);
    await flush();
    expect(m.replace).toHaveBeenCalledWith("/manage/unlock");
  });

  it("M1: re-showing the tab (an Activity or tab switch) asks again, hiding it does not", () => {
    at("/manage");
    render(<ManageExit tenantSlug="bistro" />);
    const vis = vi.spyOn(document, "visibilityState", "get");
    vis.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(stays()).toHaveLength(1);
    vis.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(stays()).toHaveLength(2);
    vis.mockRestore();
  });

  it("L4: nothing is sent while the page is prerendering; it is sent on prerenderingchange", () => {
    Object.defineProperty(document, "prerendering", { value: true, configurable: true });
    at("/manage");
    render(<ManageExit tenantSlug="bistro" />);
    expect(stays()).toHaveLength(0);
    Object.defineProperty(document, "prerendering", { value: false, configurable: true });
    document.dispatchEvent(new Event("prerenderingchange"));
    expect(stays()).toHaveLength(1);
    Reflect.deleteProperty(document, "prerendering");
  });

  it("L1: the revoke is sent only after a slow stay has settled, so it is the last request", async () => {
    let finish: (r: Response) => void = () => {};
    m.manageRevoke.mockImplementation((url: unknown) =>
      String(url).startsWith(MANAGE_STAY_URL)
        ? new Promise<Response>((r) => (finish = r))
        : Promise.resolve(new Response(null, { status: 204 })),
    );
    at("/manage/qr");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    at("/pos");
    unmount();
    await vi.advanceTimersByTimeAsync(100);
    expect(revokes()).toHaveLength(0); // stay still in flight
    finish(new Response(null, { status: 204 }));
    await flush();
    expect(revokes()).toHaveLength(1);
  });

  it("L1: a stay that fails does not block the revoke", async () => {
    m.manageRevoke.mockImplementation(async (url: unknown) => {
      if (String(url).startsWith(MANAGE_STAY_URL)) throw new Error("offline");
      return new Response(null, { status: 204 });
    });
    at("/manage/qr");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    at("/pos");
    unmount();
    await vi.advanceTimersByTimeAsync(100);
    expect(revokes()).toHaveLength(1);
  });

  it("renders its children and, on the first load, no cover", async () => {
    at("/manage");
    render(
      <ManageExit tenantSlug="bistro">
        <p>Dashboard</p>
      </ManageExit>,
    );
    await flush();
    expect(screen.getByText("Dashboard")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector("[inert]")).toBeNull();
  });

  describe("cover on re-show (L-R1)", () => {
    const page = () =>
      render(
        <ManageExit tenantSlug="bistro">
          <button>Staff</button>
        </ManageExit>,
      );
    const restore = () =>
      act(() => {
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      });
    const status = (code: number) =>
      m.manageRevoke.mockImplementation(async () => new Response(null, { status: code }));

    it("covers at once, inert and aria-busy, holds the focus, and lifts on 204", async () => {
      at("/manage");
      page();
      await flush();
      let answer: (r: Response) => void = () => {};
      m.manageRevoke.mockImplementation(() => new Promise<Response>((r) => (answer = r)));
      restore();
      const cover = screen.getByRole("status");
      expect(cover.getAttribute("aria-busy")).toBe("true");
      expect(cover.className).toContain("bg-canvas"); // opaque
      expect(document.activeElement).toBe(cover);
      const content = screen.getByText("Staff", { selector: "button" }).parentElement!;
      expect(content.hasAttribute("inert")).toBe(true);
      expect(content.getAttribute("aria-hidden")).toBe("true");
      // Tab cannot leave the cover.
      const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      cover.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(true);
      await act(async () => {
        answer(new Response(null, { status: 204 }));
        await Promise.resolve();
      });
      expect(screen.queryByRole("status")).toBeNull();
      expect(content.hasAttribute("inert")).toBe(false);
      expect(m.replace).not.toHaveBeenCalled();
    });

    it.each([401, 403, 500, 503])(
      "a %i replaces the page with unlock and keeps the cover",
      async (code) => {
        at("/manage/qr");
        page();
        await flush();
        status(code);
        restore();
        await flush();
        expect(m.replace).toHaveBeenCalledWith("/manage/unlock?next=%2Fmanage%2Fqr");
        expect(screen.getByRole("status")).toBeTruthy();
      },
    );

    it("a network error replaces the page with unlock and keeps the cover", async () => {
      at("/manage");
      page();
      await flush();
      m.manageRevoke.mockImplementation(async () => {
        throw new TypeError("offline");
      });
      restore();
      await flush();
      expect(m.replace).toHaveBeenCalledWith("/manage/unlock");
      expect(screen.getByRole("status")).toBeTruthy();
    });

    it("no answer within the timeout counts as a failure", async () => {
      at("/manage");
      page();
      await flush();
      m.manageRevoke.mockImplementation(
        (_url: unknown, init?: unknown) =>
          new Promise<Response>((_r, reject) =>
            (init as RequestInit).signal!.addEventListener("abort", () =>
              reject(new Error("aborted")),
            ),
          ),
      );
      restore();
      await vi.advanceTimersByTimeAsync(MANAGE_STAY_TIMEOUT_MS - 100);
      expect(m.replace).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(m.replace).toHaveBeenCalledWith("/manage/unlock");
      expect(screen.getByRole("status")).toBeTruthy();
    });

    it("re-showing the tab covers too", async () => {
      at("/manage");
      page();
      await flush();
      status(500);
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(screen.getByRole("status")).toBeTruthy();
      await flush();
      expect(m.replace).toHaveBeenCalledWith("/manage/unlock");
    });

    it("a route shown again from a hidden Activity covers and checks", async () => {
      at("/manage");
      const tree = (mode: "visible" | "hidden") => (
        <Activity mode={mode}>
          <ManageExit tenantSlug="bistro">
            <p>Staff list</p>
          </ManageExit>
        </Activity>
      );
      const { rerender } = render(tree("visible"));
      await flush();
      expect(screen.queryByRole("status")).toBeNull();
      rerender(tree("hidden"));
      status(401);
      rerender(tree("visible"));
      expect(screen.getByRole("status")).toBeTruthy();
      await flush();
      expect(m.replace).toHaveBeenCalledWith("/manage/unlock");
    });

    it("a normal slide (a move inside /manage) never covers, and only a 401 replaces", async () => {
      at("/manage");
      const { rerender } = page();
      await flush();
      status(500);
      at("/manage/qr");
      rerender(
        <ManageExit tenantSlug="bistro">
          <button>Staff</button>
        </ManageExit>,
      );
      await flush();
      expect(screen.queryByRole("status")).toBeNull();
      expect(m.replace).not.toHaveBeenCalled();
    });

    it("a hung stay (aborted by the timeout) does not block the revoke forever", async () => {
      at("/manage/qr");
      m.manageRevoke.mockImplementation((url: unknown, init?: unknown) =>
        String(url).startsWith(MANAGE_STAY_URL)
          ? new Promise<Response>((_r, reject) =>
              (init as RequestInit).signal!.addEventListener("abort", () => reject(new Error("a"))),
            )
          : Promise.resolve(new Response(null, { status: 204 })),
      );
      const { unmount } = render(<ManageExit tenantSlug="bistro" />);
      at("/pos");
      unmount();
      await vi.advanceTimersByTimeAsync(MANAGE_STAY_TIMEOUT_MS + 200);
      for (let i = 0; i < 5; i++) await flush(); // let the promise chain (abort, settle, revoke) finish
      expect(revokes()).toHaveLength(1);
    });
  });
});
