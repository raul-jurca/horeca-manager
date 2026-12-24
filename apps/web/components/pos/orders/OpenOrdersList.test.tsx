// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { filterCounts, type OrderState } from "@/lib/domain/order-state";
import type { OpenOrderRow, OpenOrdersSnapshot } from "@/lib/pos/types";
import { FORMAT } from "../fixtures";

vi.mock("@/app/r/[tenant]/pos/bill-actions", () => ({ getOpenOrdersAction: vi.fn() }));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({ useTenantChannel: () => "live" }));

import { OpenOrdersList } from "./OpenOrdersList";
import { OrdersTabs } from "./OrdersTabs";

afterEach(cleanup);

function row(n: number, label: string, state: OrderState, total = 1000): OpenOrderRow {
  return {
    id: `id-${n}`,
    number: n,
    tableId: `t-${n}`,
    tableLabel: label,
    openedAt: "2026-12-24T18:00:00.000Z",
    openerName: "Andrei P.",
    state,
    summary: { first: [{ quantity: 2, name: "Soup" }], more: 3 },
    waitingSince: state === "preparing" ? "2026-12-24T18:30:00.000Z" : null,
    totalMinor: total,
  };
}

function snapshot(orders: OpenOrderRow[]): OpenOrdersSnapshot {
  return {
    tenantId: "t",
    format: FORMAT,
    timezone: "Europe/Bucharest",
    serverTime: "2026-12-24T19:00:00.000Z",
    orders,
    openCount: orders.length,
    openTotalMinor: orders.reduce((s, o) => s + o.totalMinor, 0),
    counts: filterCounts(orders),
  };
}

const ROWS = [
  row(52, "7", "preparing", 55800),
  row(57, "17", "ready", 3600),
  row(48, "2", "served", 21400),
  row(44, "5", "bill_requested", 18600),
];

const rows = () => screen.queryAllByTestId("open-order");

describe("OpenOrdersList", () => {
  it("renders rows with table, number, summary, waiter, state text and total", () => {
    render(<OpenOrdersList slug="b" initial={snapshot(ROWS)} tablesHref="/pos/tables" />);
    expect(rows()).toHaveLength(4);
    const first = rows()[0]!;
    expect(first.getAttribute("href")).toBe("/pos/tables/t-52");
    expect(first.textContent).toMatch(/Table 7 · #52/);
    expect(first.textContent).toMatch(/2 × Soup and 3 more/);
    expect(first.textContent).toMatch(/Andrei P\./);
    expect(first.textContent).toMatch(/Preparing/);
    expect(first.textContent).toMatch(/558,00/);
    expect(screen.getByTestId("orders-header").textContent).toMatch(/4 open orders/);
  });

  it("shows a count on each chip and filters by it", () => {
    render(<OpenOrdersList slug="b" initial={snapshot(ROWS)} tablesHref="/pos/tables" />);
    const group = screen.getByRole("group", { name: "Filter by state" });
    expect(within(group).getByRole("button", { name: /^All\s*4$/ })).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: /^Ready\s*1$/ }));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.textContent).toMatch(/#57/);
  });

  it("searches by order number exactly and by table", () => {
    render(<OpenOrdersList slug="b" initial={snapshot(ROWS)} tablesHref="/pos/tables" />);
    const search = screen.getByLabelText("Search by table or order number");
    fireEvent.change(search, { target: { value: "#52" } });
    expect(rows()).toHaveLength(1);
    fireEvent.change(search, { target: { value: "7" } }); // table 7, not order 57, not table 17
    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.textContent).toMatch(/#52/);
    fireEvent.change(search, { target: { value: "99" } });
    expect(screen.getByText("No orders match.")).toBeTruthy();
  });

  it("shows an empty state", () => {
    render(<OpenOrdersList slug="b" initial={snapshot([])} tablesHref="/pos/tables" />);
    expect(screen.getByText("No open orders.")).toBeTruthy();
  });
});

describe("OrdersTabs", () => {
  it("shows Closed today only to owner and manager", () => {
    const { unmount } = render(<OrdersTabs ordersHref="/pos/orders" active="open" canSeeClosed />);
    expect(screen.getByRole("link", { name: "Closed today" }).getAttribute("href")).toBe(
      "/pos/orders?tab=closed",
    );
    unmount();
    render(<OrdersTabs ordersHref="/pos/orders" active="open" canSeeClosed={false} />);
    expect(screen.queryByRole("link", { name: "Closed today" })).toBeNull();
  });
});
