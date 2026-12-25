// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  pathname: "/manage",
  manageRevoke: vi.fn(async () => new Response(null, { status: 204 })),
}));

vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname }));

import { ManageExit, MANAGE_LEAVE_BEACON, MANAGE_REVOKE_URL, MANAGE_STAY_URL } from "./ManageExit";

const revokes = () =>
  m.manageRevoke.mock.calls.filter((c) => (c as unknown[])[0] === MANAGE_REVOKE_URL);
const at = (path: string) => window.history.pushState({}, "", path);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal("fetch", m.manageRevoke);
  Object.defineProperty(navigator, "sendBeacon", { value: vi.fn(() => true), configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  at("/");
});

describe("ManageExit", () => {
  it("revokes after unmount when the address is outside /manage (path form)", () => {
    at("/r/bistro/manage/qr");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    at("/r/bistro/pos");
    unmount();
    expect(revokes()).toHaveLength(0); // not before the tick
    vi.advanceTimersByTime(100);
    expect(revokes()).toHaveLength(1);
    expect(m.manageRevoke).toHaveBeenCalledWith(
      MANAGE_REVOKE_URL,
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("revokes on the subdomain form, for /account too", () => {
    at("/manage");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    at("/account");
    unmount();
    vi.advanceTimersByTime(100);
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

  it("does not treat another tenant's or a look-alike path as /manage", () => {
    at("/r/other/manage");
    const { unmount } = render(<ManageExit tenantSlug="bistro" />);
    unmount();
    vi.advanceTimersByTime(100);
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
      MANAGE_STAY_URL,
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("slides again on every move inside /manage (the proxy does not slide on client navigations)", () => {
    at("/manage");
    const { rerender } = render(<ManageExit tenantSlug="bistro" />);
    const stays = () =>
      m.manageRevoke.mock.calls.filter((c) => (c as unknown[])[0] === MANAGE_STAY_URL);
    expect(stays()).toHaveLength(1);
    at("/manage/qr");
    rerender(<ManageExit tenantSlug="bistro" />);
    expect(stays()).toHaveLength(2);
    rerender(<ManageExit tenantSlug="bistro" />); // same path: nothing new
    expect(stays()).toHaveLength(2);
  });

  it("renders nothing", () => {
    at("/manage");
    const { container } = render(<ManageExit tenantSlug="bistro" />);
    expect(container.innerHTML).toBe("");
  });
});
