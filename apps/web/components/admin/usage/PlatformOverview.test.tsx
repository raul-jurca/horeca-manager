// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminUsageHistoryRow, AdminUsageRow } from "@repo/shared";
import type { AdminContext } from "@/lib/auth/admin-types";

vi.mock("server-only", () => ({}));
const getAll = vi.fn();
const getHistory = vi.fn();
vi.mock("@/lib/admin/get-admin-usage", () => ({
  getAdminUsageAll: (...a: unknown[]) => getAll(...a),
  getAdminUsageHistory: (...a: unknown[]) => getHistory(...a),
}));

import { PlatformOverview } from "./PlatformOverview";

const ctx = { userId: "u", email: "admin@platform.test" } as unknown as AdminContext;

let n = 0;
function row(over: Partial<AdminUsageRow> = {}): AdminUsageRow {
  n += 1;
  const id = String(n).padStart(12, "0");
  return {
    tenant_id: `10000000-0000-0000-0000-${id}`,
    slug: `r-${n}`,
    name: `Restaurant ${n}`,
    created_at: `2027-01-${String(n).padStart(2, "0")}T10:00:00Z`,
    plan_code: "full",
    is_demo: false,
    active: true,
    complimentary: false,
    billing_state: "ok",
    orders: 0,
    revenue: {},
    reservations: 0,
    queue_joins: 0,
    outbox_messages: 0,
    outbox_by_status: {},
    active_staff: 1,
    max_staff: null,
    menu_items: 0,
    tables: 0,
    last_activity_at: null,
    ...over,
  };
}

async function renderOverview() {
  render(await PlatformOverview({ admin: ctx }));
}

beforeEach(() => {
  n = 0;
  getAll.mockReset();
  getHistory.mockReset();
});

describe("PlatformOverview", () => {
  it("asks for 30 days and 12 months", async () => {
    getAll.mockResolvedValue([]);
    getHistory.mockResolvedValue([]);
    await renderOverview();
    expect(getAll).toHaveBeenCalledWith(ctx, 30);
    expect(getHistory).toHaveBeenCalledWith(ctx, 12);
  });

  it("shows the counts, the totals per currency and the two rankings with links to Usage", async () => {
    const busy = row({ orders: 5, revenue: { RON: 10000 } });
    const quiet = row({ reservations: 1, revenue: { EUR: 250 } });
    getAll.mockResolvedValue([
      busy,
      quiet,
      row({ is_demo: true, orders: 40, complimentary: true, revenue: { RON: 500 } }),
      row({ active: false, billing_state: "overdue" }),
    ]);
    getHistory.mockResolvedValue([]);
    await renderOverview();

    const figure = (label: string) =>
      screen.getByText(label, { selector: "dt" }).nextElementSibling!.textContent;
    expect(figure("Restaurants")).toBe("4");
    expect(figure("Active")).toBe("3");
    expect(figure("Deactivated")).toBe("1");
    expect(figure("Complimentary")).toBe("1");
    expect(figure("Overdue")).toBe("1");
    expect(figure("Closed orders")).toBe("45");

    const revenue = within(screen.getByTestId("overview-revenue")).getAllByRole("listitem");
    expect(revenue.map((l) => l.textContent)).toEqual(["2.50\u00a0EUR", "105.00\u00a0RON"]);

    const most = screen.getByTestId("ranking-most");
    expect(within(most).getAllByRole("row").slice(1).length).toBe(2);
    expect(within(most).getByTestId("ranking-most-r-1")).toBeTruthy();
    expect(within(most).queryByText("Restaurant 3")).toBeNull();
    expect(within(most).queryByText("Restaurant 4")).toBeNull();
    const link = within(most).getByRole("link", { name: "Usage, Restaurant 1" });
    expect(link.getAttribute("href")).toBe(`/admin/tenants/${busy.tenant_id}/usage`);
    const least = screen.getByTestId("ranking-least");
    expect(within(least).getByTestId("ranking-least-r-2")).toBeTruthy();
  });

  it("says 'No history yet' without snapshots", async () => {
    getAll.mockResolvedValue([row()]);
    getHistory.mockResolvedValue([]);
    await renderOverview();
    expect(screen.getByText("No history yet")).toBeTruthy();
  });

  it("lists the monthly history, one revenue line per currency", async () => {
    const month: AdminUsageHistoryRow = {
      month: "2027-01-01",
      restaurants: 3,
      orders: 120,
      reservations: 30,
      queue_joins: 20,
      outbox_messages: 70,
      revenue: { RON: 1234500, EUR: 1000 },
    };
    getAll.mockResolvedValue([row()]);
    getHistory.mockResolvedValue([month]);
    await renderOverview();
    const r = screen.getByTestId("history-2027-01-01");
    expect(within(r).getByText("Jan 2027")).toBeTruthy();
    expect(within(r).getByText("120")).toBeTruthy();
    expect(
      within(r)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual(["10.00\u00a0EUR", "12,345.00\u00a0RON"]);
    expect(screen.queryByText("No history yet")).toBeNull();
  });

  it("shows an inline error, not a crash, when the data cannot load", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    getAll.mockRejectedValue(new Error("db down"));
    getHistory.mockResolvedValue([]);
    await renderOverview();
    expect(screen.getByTestId("platform-overview-error").textContent).toContain("could not load");
    expect(screen.queryByTestId("platform-overview")).toBeNull();
    spy.mockRestore();
  });
});
