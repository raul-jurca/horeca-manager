// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  DEFAULT_MONEY_FORMAT,
  type InboxReadyOrder,
  type InboxRequest,
  type RequestsInbox,
} from "@repo/shared";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestsActionResult, RequestsSnapshot } from "@/lib/requests/types";

// ---- fixtures ----
export const TENANT_ID = "11111111-1111-4111-8111-111111111111";
export const ME = "00000000-0000-4000-8000-00000000000a";
export const WANDA = "00000000-0000-4000-8000-00000000000b";
export const WALT = "00000000-0000-4000-8000-00000000000c";
export const tableId = (n: number) =>
  `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
export const rid = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`;
export const oid = (n: number) => `00000000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}`;

/** 12:00 UTC on 2026-12-26, plus `min` minutes. */
export const at = (min: number) => new Date(Date.UTC(2026, 11, 26, 12, min)).toISOString();

export function request(over: Partial<InboxRequest> & { id: string }): InboxRequest {
  return {
    table_id: tableId(1),
    table_label: "1",
    kind: "call",
    extras: [],
    payment: null,
    separate: null,
    status: "open",
    created_at: at(0),
    taken_at: null,
    expires_at: at(30),
    taken_by: null,
    taken_by_name: null,
    assigned_to: null,
    order_id: null,
    order_number: null,
    order_total_minor: null,
    currency: null,
    opened_by: null,
    version: 1,
    ...over,
  };
}

export function readyOrder(over: Partial<InboxReadyOrder> & { order_id: string }): InboxReadyOrder {
  return {
    order_number: 48,
    table_id: tableId(2),
    table_label: "2",
    ready_since: at(4),
    opened_by: null,
    summary: {
      lines: [
        { name: "Burger", quantity: 2 },
        { name: "Fries", quantity: 1 },
      ],
      more: 1,
    },
    ...over,
  };
}

export function inbox(over: Partial<RequestsInbox> = {}): RequestsInbox {
  return {
    now: at(5),
    requests: [],
    ready_orders: [],
    resolved_today: { requests: 0, orders: 0 },
    recent: [],
    colleagues: [
      { user_id: ME, display_name: "Mara", role: "owner" },
      { user_id: WANDA, display_name: "Wanda", role: "waiter" },
      { user_id: WALT, display_name: "Walt", role: "manager" },
    ],
    ...over,
  };
}

export function snapshot(over: Partial<RequestsInbox> = {}): RequestsSnapshot {
  return {
    tenantId: TENANT_ID,
    userId: ME,
    role: "waiter",
    timezone: "Europe/Bucharest",
    format: DEFAULT_MONEY_FORMAT,
    inbox: inbox(over),
  };
}

const m = vi.hoisted(() => ({
  take: vi.fn(),
  assign: vi.fn(),
  finish: vi.fn(),
  serve: vi.fn(),
  reload: vi.fn(),
  push: vi.fn(),
  channel: vi.fn(),
}));

vi.mock("@/app/r/[tenant]/pos/requests/actions", () => ({
  takeRequest: m.take,
  assignRequest: m.assign,
  finishRequest: m.finish,
  serveReadyOrder: m.serve,
  getRequestsSnapshotAction: m.reload,
  getRequestsSummaryAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({
  useTenantChannel: (opts: unknown) => {
    m.channel(opts);
    return "live";
  },
}));

import { resetRequestsLive } from "./RequestsLive";
import { RequestsScreen } from "./RequestsScreen";

const TABLES = "/r/bistro/pos/tables";
const ok = <T,>(data: T): RequestsActionResult<T> => ({ ok: true, data });
const fail = (code: string, message: string): RequestsActionResult<never> => ({
  ok: false,
  error: { code, message } as never,
});

function setup(snap: RequestsSnapshot = snapshot(), focusTableId: string | null = null) {
  m.reload.mockResolvedValue(ok(snap));
  return render(
    <RequestsScreen slug="bistro" initial={snap} tablesHref={TABLES} focusTableId={focusTableId} />,
  );
}

/** Advance the clock in steps of 10 s, each in its own act, so React re-renders and re-arms the screen's timer. */
async function tick(ms: number) {
  for (let spent = 0; spent < ms; spent += 10_000) {
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
  }
}

const rows = () => screen.getAllByTestId("request-row");
const row = (n: number) => rows()[n]!;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  resetRequestsLive();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RequestsScreen: the list (AC 18)", () => {
  const snap = snapshot({
    requests: [
      request({
        id: rid(1),
        table_id: tableId(8),
        table_label: "8",
        created_at: at(3),
        expires_at: at(33),
      }),
      request({
        id: rid(2),
        table_id: tableId(5),
        table_label: "5",
        kind: "bill",
        created_at: at(2),
        expires_at: at(32),
        payment: "card",
        separate: false,
        order_id: oid(5),
        order_number: 31,
        order_total_minor: 18600,
        currency: "RON",
      }),
      request({
        id: rid(3),
        table_id: tableId(14),
        table_label: "14",
        kind: "extras",
        extras: ["cutlery", "water"], // the database's order; the screen shows the guest page's order
        created_at: at(4),
        expires_at: at(34),
      }),
    ],
    ready_orders: [readyOrder({ order_id: oid(2), ready_since: at(1) })],
    resolved_today: { requests: 4, orders: 3 },
  });

  it("lists requests and ready orders oldest first, with titles, ages and the bill details", () => {
    setup(snap);
    const titles = rows().map((r) => within(r).getByRole("heading", { level: 3 }).textContent);
    expect(titles).toEqual([
      "Table 2's order is ready",
      "Table 5 asks for the bill",
      "Table 8 is calling",
      "Table 14 needs Water, Cutlery",
    ]);
    expect(row(0).textContent).toContain("On the pass · 4 min ago");
    expect(row(0).textContent).toContain("#48");
    expect(row(0).textContent).toContain("Burger ×2, Fries and 1 more");
    expect(row(1).textContent).toContain("3 min ago");
    expect(row(1).textContent?.replace(/\u00a0/g, " ")).toContain("186,00 lei");
    expect(row(1).textContent).toContain("card, one bill");
    expect(row(2).textContent).toContain("2 min ago");
  });

  it("shows Open and Resolved today counts", () => {
    setup(snap);
    expect(screen.getByTestId("open-count").textContent).toContain("4");
    expect(screen.getByTestId("resolved-count").textContent).toContain("7");
  });

  it("says Ready, Open or Taken in words with an icon, not by colour alone", () => {
    setup(snap);
    expect(within(row(0)).getByText("Ready")).toBeTruthy();
    expect(within(row(2)).getByText("Open")).toBeTruthy();
  });

  it("shows an empty state when nothing is open", () => {
    setup(snapshot());
    expect(screen.getByText("Nothing to resolve")).toBeTruthy();
    expect(screen.queryAllByTestId("request-row")).toHaveLength(0);
  });

  it("names who took a request, and who an open one was handed to", () => {
    setup(
      snapshot({
        requests: [
          request({
            id: rid(1),
            status: "taken",
            taken_by: WANDA,
            taken_by_name: "Wanda",
            taken_at: at(2),
          }),
          request({
            id: rid(2),
            table_id: tableId(2),
            table_label: "T2",
            created_at: at(1),
            assigned_to: WALT,
          }),
        ],
      }),
    );
    expect(within(row(0)).getByText("Taken by Wanda")).toBeTruthy();
    expect(within(row(1)).getByText("Handed to Walt")).toBeTruthy();
  });
});

describe("RequestsScreen: row actions (AC 19)", () => {
  // the accessible name is "<action>, table <label>"; the visible text also holds the hidden pending label
  const names = (r: HTMLElement) =>
    within(r)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label")?.split(", table")[0]);

  it("offers I'll take it and Hand to a colleague on an open call", () => {
    setup(snapshot({ requests: [request({ id: rid(1) })] }));
    expect(names(row(0))).toEqual(["I'll take it", "Hand to a colleague"]);
  });

  it("offers Done and Hand to a colleague on a request I took", () => {
    setup(
      snapshot({
        requests: [
          request({
            id: rid(1),
            status: "taken",
            taken_by: ME,
            taken_by_name: "Mara",
            taken_at: at(1),
          }),
        ],
      }),
    );
    expect(names(row(0))).toEqual(["Done", "Hand to a colleague"]);
  });

  it("offers only Done on a request someone else took", () => {
    setup(
      snapshot({
        requests: [
          request({
            id: rid(1),
            status: "taken",
            taken_by: WANDA,
            taken_by_name: "Wanda",
            taken_at: at(1),
          }),
        ],
      }),
    );
    expect(names(row(0))).toEqual(["Done"]);
  });

  it("offers Open the bill, Hand to a colleague and Done on a bill request", () => {
    setup(
      snapshot({
        requests: [request({ id: rid(1), kind: "bill", payment: "cash", separate: true })],
      }),
    );
    expect(names(row(0))).toEqual(["Open the bill", "Hand to a colleague", "Done"]);
    expect(row(0).textContent).toContain("cash, separately");
  });

  it("offers Served and an Open order link on a ready order, no hand-off", () => {
    setup(snapshot({ ready_orders: [readyOrder({ order_id: oid(2) })] }));
    expect(names(row(0))).toEqual(["Served"]);
    expect(
      within(row(0))
        .getByRole("link", { name: /Open order/ })
        .getAttribute("href"),
    ).toBe(`${TABLES}/${tableId(2)}`);
  });

  it("every action is at least 44 px tall (min-h-11)", () => {
    setup(snapshot({ requests: [request({ id: rid(1) })] }));
    for (const b of within(row(0)).getAllByRole("button"))
      expect(b.className).toContain("min-h-11");
  });

  it("takes a request, then reloads", async () => {
    const after = snapshot({
      requests: [
        request({
          id: rid(1),
          status: "taken",
          taken_by: ME,
          taken_by_name: "Mara",
          taken_at: at(5),
          version: 2,
        }),
      ],
    });
    m.take.mockResolvedValue(ok({ id: rid(1) }));
    setup(snapshot({ requests: [request({ id: rid(1) })] }));
    m.reload.mockResolvedValue(ok(after));
    fireEvent.click(screen.getByRole("button", { name: /I'll take it/ }));
    await waitFor(() => expect(m.take).toHaveBeenCalledWith("bistro", { id: rid(1) }));
    await waitFor(() => expect(within(row(0)).getByText("Taken by you")).toBeTruthy());
    expect(names(row(0))).toEqual(["Done", "Hand to a colleague"]);
  });

  it("tells the loser who got it (GR004) and refreshes the row", async () => {
    m.take.mockResolvedValue(fail("already_taken", "Already taken by Wanda."));
    setup(snapshot({ requests: [request({ id: rid(1) })] }));
    m.reload.mockResolvedValue(
      ok(
        snapshot({
          requests: [
            request({
              id: rid(1),
              status: "taken",
              taken_by: WANDA,
              taken_by_name: "Wanda",
              taken_at: at(5),
              version: 2,
            }),
          ],
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /I'll take it/ }));
    await waitFor(() => expect(screen.getByText("Already taken by Wanda.")).toBeTruthy());
    expect(within(row(0)).getByText("Taken by Wanda")).toBeTruthy();
  });

  it("finishes a request with the version it was shown at", async () => {
    m.finish.mockResolvedValue(ok({ id: rid(1) }));
    setup(
      snapshot({
        requests: [
          request({
            id: rid(1),
            status: "taken",
            taken_by: ME,
            taken_by_name: "Mara",
            taken_at: at(1),
            version: 7,
          }),
        ],
      }),
    );
    m.reload.mockResolvedValue(ok(snapshot()));
    fireEvent.click(screen.getByRole("button", { name: /Done/ }));
    await waitFor(() =>
      expect(m.finish).toHaveBeenCalledWith("bistro", { id: rid(1), version: 7 }),
    );
    await waitFor(() => expect(screen.getByText("Nothing to resolve")).toBeTruthy());
  });

  it("serves a ready order", async () => {
    m.serve.mockResolvedValue(ok(2));
    setup(snapshot({ ready_orders: [readyOrder({ order_id: oid(2) })] }));
    m.reload.mockResolvedValue(ok(snapshot()));
    fireEvent.click(screen.getByRole("button", { name: /Served/ }));
    await waitFor(() => expect(m.serve).toHaveBeenCalledWith("bistro", { order_id: oid(2) }));
    await waitFor(() => expect(screen.queryAllByTestId("request-row")).toHaveLength(0));
  });

  it("Open the bill claims an open request, then goes to the bill of that table", async () => {
    m.take.mockResolvedValue(ok({ id: rid(1) }));
    setup(snapshot({ requests: [request({ id: rid(1), kind: "bill", table_id: tableId(5) })] }));
    fireEvent.click(screen.getByRole("button", { name: /Open the bill/ }));
    await waitFor(() => expect(m.push).toHaveBeenCalledWith(`${TABLES}/${tableId(5)}/bill`));
    expect(m.take).toHaveBeenCalledWith("bistro", { id: rid(1) });
  });

  it("Open the bill on a taken request just goes there", async () => {
    setup(
      snapshot({
        requests: [
          request({
            id: rid(1),
            kind: "bill",
            table_id: tableId(5),
            status: "taken",
            taken_by: WANDA,
            taken_by_name: "Wanda",
            taken_at: at(1),
          }),
        ],
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Open the bill/ }));
    await waitFor(() => expect(m.push).toHaveBeenCalled());
    expect(m.take).not.toHaveBeenCalled();
  });
});

describe("RequestsScreen: hand to a colleague (AC 19)", () => {
  const taken = snapshot({
    requests: [
      request({
        id: rid(1),
        table_label: "8",
        status: "taken",
        taken_by: ME,
        taken_by_name: "Mara",
        taken_at: at(1),
        version: 3,
      }),
    ],
  });

  it("lists the other active colleagues and assigns with the shown version", async () => {
    m.assign.mockResolvedValue(ok({ id: rid(1) }));
    setup(taken);
    fireEvent.click(screen.getByRole("button", { name: /Hand to a colleague/ }));
    const dialog = screen.getByRole("dialog");
    const choices = within(dialog)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(choices).toEqual(["Wandawaiter", "Waltmanager"]);
    m.reload.mockResolvedValue(
      ok(
        snapshot({
          requests: [
            request({
              id: rid(1),
              table_label: "8",
              status: "taken",
              taken_by: WANDA,
              taken_by_name: "Wanda",
              assigned_to: WANDA,
              taken_at: at(1),
              version: 4,
            }),
          ],
        }),
      ),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: /Wanda/ }));
    await waitFor(() =>
      expect(m.assign).toHaveBeenCalledWith("bistro", { id: rid(1), assignee: WANDA, version: 3 }),
    );
    // after a hand-off of a taken request the row shows as taken by the colleague
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(row(0)).getByText("Taken by Wanda")).toBeTruthy();
  });

  it("shows the refusal inside the dialog and keeps it open (GR007)", async () => {
    m.assign.mockResolvedValue(
      fail("invalid_assignee", "That colleague is not active any more. Choose another."),
    );
    setup(taken);
    fireEvent.click(screen.getByRole("button", { name: /Hand to a colleague/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Walt/ }));
    await waitFor(() =>
      expect(within(screen.getByRole("dialog")).getByText(/not active any more/)).toBeTruthy(),
    );
  });

  it("closes the dialog and shows the row as it is now when it changed meanwhile (stale version)", async () => {
    m.assign.mockResolvedValue(
      fail("stale_version", "Someone changed this request. Check it again."),
    );
    setup(taken);
    fireEvent.click(screen.getByRole("button", { name: /Hand to a colleague/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Walt/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(/Someone changed this request/)).toBeTruthy();
  });

  it("says so when there is no one else to hand it to", () => {
    setup({
      ...taken,
      inbox: { ...taken.inbox, colleagues: [{ user_id: ME, display_name: "Mara", role: "owner" }] },
    });
    fireEvent.click(screen.getByRole("button", { name: /Hand to a colleague/ }));
    expect(screen.getByText("No other active colleague to hand it to.")).toBeTruthy();
  });
});

describe("RequestsScreen: Only my tables (AC 21)", () => {
  const snap = snapshot({
    requests: [
      request({
        id: rid(1),
        table_label: "A",
        table_id: tableId(1),
        created_at: at(1),
        opened_by: WANDA,
      }),
      request({
        id: rid(2),
        table_label: "B",
        table_id: tableId(2),
        created_at: at(2),
        opened_by: ME,
      }),
      request({
        id: rid(3),
        table_label: "C",
        table_id: tableId(3),
        created_at: at(3),
        assigned_to: ME,
      }),
    ],
  });

  it("is off by default and shows its own count", () => {
    setup(snap);
    const sw = screen.getByRole("switch", { name: /Only my tables \(2\)/ }) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    expect(rows()).toHaveLength(3);
  });

  it("filters, puts what was handed to me first, and is remembered on this device", () => {
    setup(snap);
    fireEvent.click(screen.getByRole("switch", { name: /Only my tables/ }));
    expect(rows().map((r) => r.getAttribute("data-table-id"))).toEqual([tableId(3), tableId(2)]);
    expect(window.localStorage.getItem(`hm-requests-only-mine:${snap.tenantId}:${ME}`)).toBe("1");
    cleanup();
    setup(snap);
    expect(
      (screen.getByRole("switch", { name: /Only my tables/ }) as HTMLInputElement).checked,
    ).toBe(true);
    expect(rows()).toHaveLength(2);
  });

  it("explains an empty filtered list without hiding that others are open", () => {
    window.localStorage.setItem(`hm-requests-only-mine:${snap.tenantId}:${ME}`, "1");
    setup(snapshot({ requests: [request({ id: rid(1), opened_by: WANDA })] }));
    expect(screen.getByText("Nothing on your tables")).toBeTruthy();
    expect(screen.getByTestId("open-count").textContent).toContain("1");
  });
});

describe("RequestsScreen: recently resolved (AC 23)", () => {
  it("lists up to ten with time, what, who and how long; served orders and system closes have no name", () => {
    setup(
      snapshot({
        recent: [
          {
            kind: "request",
            id: rid(1),
            at: "2026-12-26T17:38:00+00:00",
            table_label: "14",
            request_kind: "extras",
            extras: ["cutlery"],
            order_number: null,
            resolved_by_name: "Andrei",
            duration_seconds: 60,
          },
          {
            kind: "order",
            id: oid(6),
            at: "2026-12-26T17:31:00+00:00",
            table_label: "6",
            request_kind: null,
            extras: [],
            order_number: 7,
            resolved_by_name: null,
            duration_seconds: 120,
          },
          {
            kind: "request",
            id: rid(2),
            at: "2026-12-26T17:20:00+00:00",
            table_label: "3",
            request_kind: "call",
            extras: [],
            order_number: null,
            resolved_by_name: null,
            duration_seconds: 3600,
          },
        ],
      }),
    );
    const aside = screen.getByRole("complementary");
    const items = within(aside)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items[0]).toBe("19:38Table 14 asked for cutleryAndrei, in 1 min");
    expect(items[1]).toBe("19:31Table 6's order servedin 2 min");
    expect(items[2]).toBe("19:20Table 3 called the waiterClosed automatically");
  });

  it("has an empty line", () => {
    setup(snapshot());
    expect(screen.getByText("Nothing resolved yet today.")).toBeTruthy();
  });
});

describe("RequestsScreen: live updates and expiry (AC 20, 24)", () => {
  it("listens to the orders topic and reloads on a change and on (re)subscribe", () => {
    setup();
    const opts = m.channel.mock.calls.at(-1)![0] as {
      topic: string;
      onChange: () => void;
      onSubscribed: () => void;
    };
    expect(opts.topic).toBe("orders");
    m.reload.mockClear();
    act(() => opts.onChange());
    act(() => opts.onSubscribed());
    expect(m.reload).toHaveBeenCalledTimes(2);
  });

  it("hides a request on a timer when its expires_at passes, with no broadcast (AC 20)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date(at(5)));
    setup(
      snapshot({
        requests: [
          request({ id: rid(1), table_label: "soon", expires_at: at(7) }),
          request({ id: rid(2), table_id: tableId(2), table_label: "later", expires_at: at(40) }),
        ],
        ready_orders: [readyOrder({ order_id: oid(2) })],
      }),
    );
    expect(rows()).toHaveLength(3);
    // before the first tick the screen reads the database clock; one tick moves it to the device clock
    await tick(60_000);
    expect(rows()).toHaveLength(3);
    await tick(2 * 60_000);
    expect(rows().map((r) => r.getAttribute("data-key"))).toEqual([
      `request:${rid(2)}`,
      `ready:${oid(2)}`,
    ]);
    expect(screen.getByTestId("open-count").textContent).toContain("2");
  });

  it("corrects for a device clock that is off: the database's clock decides", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    // the device is 10 minutes ahead of the database
    vi.setSystemTime(new Date(at(15)));
    setup(snapshot({ requests: [request({ id: rid(1), expires_at: at(20) })] }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    expect(rows()).toHaveLength(1);
  });

  it("shows a notice and keeps the last list when a reload fails", async () => {
    setup(snapshot({ requests: [request({ id: rid(1) })] }));
    m.reload.mockResolvedValue(fail("internal", "x"));
    const opts = m.channel.mock.calls.at(-1)![0] as { onChange: () => void };
    await act(async () => opts.onChange());
    await waitFor(() => expect(screen.getByText(/Could not refresh the list/)).toBeTruthy());
    expect(rows()).toHaveLength(1);
  });
});

describe("RequestsScreen: from the map's marker (AC 26)", () => {
  it("scrolls the first row of that table into view", async () => {
    setup(
      snapshot({
        requests: [
          request({ id: rid(1), table_id: tableId(1), created_at: at(1) }),
          request({ id: rid(2), table_id: tableId(9), table_label: "T9", created_at: at(2) }),
        ],
      }),
      tableId(9),
    );
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
    expect(row(1).className).toContain("border-brand");
  });
});
