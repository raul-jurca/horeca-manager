// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/r/bistro/pos" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

import { makeOfflineApi, queueItem } from "./fixtures";
import { OfflineBanner } from "./OfflineBanner";
import { OfflineGate, worksOffline } from "./OfflineGate";
import { OfflineContext, type OfflineApi } from "./OfflineProvider";

const withApi = (api: OfflineApi, ui: ReactNode) =>
  render(<OfflineContext.Provider value={api}>{ui}</OfflineContext.Provider>);

const four = [1, 2, 3, 4].map((n) => queueItem({ key: `k${n}`, seq: n }));
const status = () => screen.getByTestId("offline-banner");

beforeEach(() => vi.clearAllMocks());

describe("OfflineBanner (spec 007 AC 30)", () => {
  it("is empty when the queue is empty", () => {
    withApi(makeOfflineApi({ online: false }), <OfflineBanner />);
    expect(status().getAttribute("role")).toBe("status");
    expect(status().textContent).toBe("");
  });

  it("says how many changes are not sent while offline, with an icon and words", () => {
    withApi(makeOfflineApi({ online: false, items: four }), <OfflineBanner />);
    expect(status().textContent).toContain("Offline: 4 changes not sent");
    expect(status().querySelector("svg")).not.toBeNull();
  });

  it("counts one change in the singular", () => {
    withApi(makeOfflineApi({ online: false, items: four.slice(0, 1) }), <OfflineBanner />);
    expect(status().textContent).toContain("Offline: 1 change not sent");
  });

  it("says it is sending while the replay runs", () => {
    withApi(makeOfflineApi({ online: true, replaying: true, items: four }), <OfflineBanner />);
    expect(status().textContent).toContain("Back online, sending…");
  });

  it("asks to sign in again, with a link, when the session is gone", () => {
    withApi(
      makeOfflineApi({ signedOut: true, items: four, loginHref: "/r/bistro/login?next=%2Fpos" }),
      <OfflineBanner />,
    );
    expect(status().textContent).toContain("Sign in again to send 4 changes");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(
      "/r/bistro/login?next=%2Fpos",
    );
  });

  it("shows nothing when the queue is not enabled (no provider)", () => {
    render(<OfflineBanner />);
    expect(status().textContent).toBe("");
  });

  it("offers Review for changes that need attention and opens the list", () => {
    const stuck = queueItem({
      key: "x",
      state: "attention",
      problem: { kind: "refused", message: "This item is sold out.", code: "unavailable_item" },
    });
    withApi(makeOfflineApi({ items: [stuck] }), <OfflineBanner />);
    expect(status().textContent).toContain("1 change needs attention");
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    const dialog = screen.getByRole("dialog", { name: "Needs attention" });
    expect(within(dialog).getByText("This item is sold out.")).toBeTruthy();
    expect(within(dialog).getByText("Table S1")).toBeTruthy();
  });
});

describe("Needs attention (spec 007 AC 35)", () => {
  const open = (extra: Partial<Parameters<typeof queueItem>[0]> = {}) =>
    queueItem({
      key: "open",
      action: "openOrder",
      orderRef: "key:open",
      state: "attention",
      tableLabel: "7",
      problem: {
        kind: "elsewhere",
        message: "This table was opened on another device.",
        code: "table_opened_elsewhere",
        otherOrderId: "o-other",
      },
      ...extra,
    });
  const dependants = [2, 3].map((n) =>
    queueItem({ key: `d${n}`, seq: n, orderRef: "key:open", input: { order_key: "open" } }),
  );
  const review = (api: OfflineApi) => {
    withApi(api, <OfflineBanner />);
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    return screen.getByRole("dialog");
  };

  it("names the table, and offers 'Add to that order' and 'Discard' for a table opened elsewhere", () => {
    const api = makeOfflineApi({ items: [open(), ...dependants], discardCount: () => 3 });
    const dialog = review(api);
    expect(within(dialog).getByText("Table 7 was opened on another device")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Retry" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add to that order" }));
    expect(api.addToThatOrder).toHaveBeenCalledWith("open");
    expect(api.discard).not.toHaveBeenCalled();
  });

  it("asks before discarding an open item, and says how many changes go with it", () => {
    const api = makeOfflineApi({ items: [open(), ...dependants], discardCount: () => 3 });
    const dialog = review(api);
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(api.discard).not.toHaveBeenCalled();
    expect(within(dialog).getByText("Discard 3 changes for table 7?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep" }));
    expect(api.discard).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, discard" }));
    expect(api.discard).toHaveBeenCalledWith("open");
  });

  it("retries or discards a refused item at once", () => {
    const refused = queueItem({
      key: "r",
      state: "attention",
      problem: { kind: "refused", message: "This order is already closed or cancelled." },
    });
    const api = makeOfflineApi({ items: [refused], discardCount: () => 1 });
    const dialog = review(api);
    fireEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
    expect(api.retry).toHaveBeenCalledWith("r");
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(api.discard).toHaveBeenCalledWith("r");
  });

  it("lists an old item as 'Older than 12 hours' with a Retry", () => {
    const old = queueItem({
      key: "o",
      state: "attention",
      problem: { kind: "old", message: "Older than 12 hours" },
    });
    const dialog = review(makeOfflineApi({ items: [old] }));
    expect(within(dialog).getByText("Older than 12 hours")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});

describe("OfflineGate (spec 007 AC 31)", () => {
  it.each([
    ["/pos", true],
    ["/r/bistro/pos", true],
    ["/r/bistro/pos/tables/abc", true],
    ["/pos/tables/abc/", true],
    ["/r/bistro/pos/tables/abc/bill", false],
    ["/r/bistro/pos/kitchen", false],
    ["/r/bistro/pos/orders", false],
    ["/r/bistro/pos/reservations", false],
    ["/r/bistro/pos/queue", false],
  ])("%s works offline: %s", (path, expected) => {
    expect(worksOffline(path)).toBe(expected);
  });

  it("makes the page element inert, with the hint, while a screen that needs a connection is offline", () => {
    nav.pathname = "/r/bistro/pos/kitchen";
    withApi(
      makeOfflineApi({ online: false }),
      <>
        <OfflineGate targetId="pos-main" />
        <main id="pos-main">
          <button>Start</button>
        </main>
      </>,
    );
    expect(screen.getByText("Needs a connection")).toBeTruthy();
    const main = document.getElementById("pos-main")!;
    expect(main.hasAttribute("inert")).toBe(true);
    expect(main.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("button", { name: "Start", hidden: true })).toBeTruthy();
  });

  it("leaves the map, an order screen and every screen while online alone", () => {
    for (const [path, online] of [
      ["/r/bistro/pos", false],
      ["/r/bistro/pos/tables/abc", false],
      ["/r/bistro/pos/kitchen", true],
    ] as const) {
      nav.pathname = path;
      const { unmount } = withApi(
        makeOfflineApi({ online }),
        <>
          <OfflineGate targetId="pos-main" />
          <main id="pos-main">
            <button>Start</button>
          </main>
        </>,
      );
      expect(screen.queryByText("Needs a connection")).toBeNull();
      expect(document.getElementById("pos-main")!.hasAttribute("inert")).toBe(false);
      unmount();
    }
  });
});
