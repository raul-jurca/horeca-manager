// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TenantMoneyFormat } from "@repo/shared";
import type { StatsDayData, StatsRangeData } from "@/lib/manage/stats";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { StatsView, type StatsState } from "./StatsView";

const FORMAT = {
  currency: "RON",
  currency_symbol: "lei",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
} as TenantMoneyFormat;

const figures = (revenue: number, bills: number) => ({
  revenue_minor: revenue,
  tips_minor: 500,
  bills,
  covers: bills * 2,
  avg_bill_minor: bills ? Math.round(revenue / bills) : 0,
  avg_per_cover_minor: bills ? Math.round(revenue / (bills * 2)) : 0,
});

const hour = (h: number, revenue: number, bills: number, inProgress = false) => ({
  hour: h,
  revenue_minor: revenue,
  tips_minor: 0,
  bills,
  inProgress,
});

const dayBlock = (currency: string, revenue: number): StatsDayData["blocks"][number] => ({
  currency,
  ...figures(revenue, 4),
  hours: [hour(18, revenue / 2, 2), hour(19, revenue / 2, 2), hour(20, 0, 0, true)],
  top_items: [
    { name: "Lemonade", quantity: 9 },
    { name: "Tiramisu", quantity: 3 },
  ],
});

const dayData = (over: Partial<StatsDayData> = {}): StatsDayData => ({
  day: "2026-12-25",
  today: "2026-12-25",
  isToday: true,
  nowHour: 20,
  timezone: "Europe/Bucharest",
  computedAt: "2026-12-25T18:02:00Z",
  tablesOccupied: 4,
  tablesTotal: 20,
  blocks: [dayBlock("RON", 59400)],
  format: FORMAT,
  ...over,
});

const rangeData = (over: Partial<StatsRangeData> = {}): StatsRangeData => ({
  period: "week",
  from: "2026-12-19",
  to: "2026-12-25",
  today: "2026-12-25",
  prevAnchor: "2026-12-18",
  nextAnchor: null,
  timezone: "Europe/Bucharest",
  computedAt: "2026-12-25T18:02:00Z",
  blocks: [
    {
      currency: "RON",
      totals: figures(59400, 5),
      days: Array.from({ length: 7 }, (_, i) => ({
        day: `2026-12-${19 + i}`,
        ...(i === 6 ? figures(59400, 5) : figures(0, 0)),
      })),
      top_items: [{ name: "Lemonade", quantity: 9 }],
    },
  ],
  format: FORMAT,
  ...over,
});

const renderView = (
  state: StatsState,
  tab: "today" | "week" | "month" = "today",
  fullPlan = true,
) =>
  render(
    <StatsView
      tab={tab}
      state={state}
      links={[]}
      currentHref="?period=today"
      fullPlan={fullPlan}
    />,
  );

afterEach(cleanup);

describe("StatsView", () => {
  it("shows the tabs with the current one marked, and links that keep the period", () => {
    renderView({ kind: "day", data: dayData() });
    const tabs = within(screen.getByRole("navigation", { name: "Period" }));
    expect(tabs.getByRole("link", { name: "Today" }).getAttribute("aria-current")).toBe("page");
    expect(tabs.getByRole("link", { name: "Week" }).getAttribute("href")).toBe("?period=week");
    expect(tabs.getByRole("link", { name: "Month" }).getAttribute("href")).toBe("?period=month");
  });

  it("disables Next at today and links Previous to the day before", () => {
    renderView({ kind: "day", data: dayData() });
    expect(screen.getByRole("link", { name: "Previous day" }).getAttribute("href")).toBe(
      "?period=today&day=2026-12-24",
    );
    expect(screen.queryByRole("link", { name: "Next day" })).toBeNull();
    expect(screen.getByText("You are at the latest period")).toBeTruthy();
  });

  it("links Next from a past day, back to plain today at the end", () => {
    renderView({
      kind: "day",
      data: dayData({ day: "2026-12-24", isToday: false, nowHour: null, tablesTotal: 20 }),
    });
    expect(screen.getByRole("link", { name: "Next day" }).getAttribute("href")).toBe(
      "?period=today",
    );
    expect(screen.queryByText("Tables occupied now")).toBeNull();
    expect(screen.getByText("Thu 24 Dec")).toBeTruthy();
  });

  it("navigates week and month by anchor", () => {
    renderView(
      { kind: "range", data: rangeData({ nextAnchor: "2026-12-25", prevAnchor: "2026-12-12" }) },
      "week",
    );
    expect(screen.getByRole("link", { name: "Previous 7 days" }).getAttribute("href")).toBe(
      "?period=week&anchor=2026-12-12",
    );
    expect(screen.getByRole("link", { name: "Next 7 days" }).getAttribute("href")).toBe(
      "?period=week",
    );
  });

  it("disables Next on the period that ends today", () => {
    renderView({ kind: "range", data: rangeData() }, "week");
    expect(screen.queryByRole("link", { name: "Next 7 days" })).toBeNull();
  });

  it("shows the tables occupied of the total and the computed time with a refresh link", () => {
    renderView({ kind: "day", data: dayData() });
    expect(screen.getByText("4 of 20")).toBeTruthy();
    expect(screen.getByText("Up to 20:02")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Refresh" })).toBeTruthy();
  });

  it("shows one block per currency, each with its own heading, never a combined total", () => {
    renderView({
      kind: "day",
      data: dayData({ blocks: [dayBlock("RON", 59400), dayBlock("EUR", 10000)] }),
    });
    expect(screen.getByRole("heading", { name: "Amounts in RON" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Amounts in EUR" })).toBeTruthy();
    expect(screen.getByText(/never added across currencies/)).toBeTruthy();
    expect(screen.getAllByText("594,00 lei")).toHaveLength(1);
    expect(screen.getAllByText("100,00 EUR").length).toBeGreaterThan(0);
    // 594,00 + 100,00 would be 694,00
    expect(screen.queryByText(/694/)).toBeNull();
  });

  it("keeps the currency heading for screen readers only with a single currency", () => {
    renderView({ kind: "day", data: dayData() });
    expect(screen.getByRole("heading", { name: "Amounts in RON" }).className).toContain("sr-only");
  });

  it("marks the hour in progress with text, in the chart and in the table alternative", () => {
    renderView({ kind: "day", data: dayData() });
    expect(screen.getAllByText("In progress").length).toBeGreaterThan(0);
    expect(screen.getByText(/dashed bar is the hour in progress \(20:00–21:00\)/)).toBeTruthy();
    const table = screen.getByRole("table", { name: "Revenue by hour (RON)" });
    const row = within(table).getByRole("row", { name: /20:00–21:00/ });
    expect(row.textContent).toContain("In progress");
    expect(within(table).getByRole("row", { name: /18:00–19:00/ }).textContent).not.toContain(
      "In progress",
    );
  });

  it("names the chart and lists every bar in a table", () => {
    renderView({ kind: "day", data: dayData() });
    const chart = screen.getByRole("img", { name: /Revenue by hour\. Highest: 18:00–19:00/ });
    expect(chart.getAttribute("aria-label")).toContain("20:00–21:00 is in progress");
    const table = screen.getByRole("table", { name: "Revenue by hour (RON)" });
    expect(within(table).getAllByRole("row")).toHaveLength(4); // header + 3 hours
    expect(within(table).getByRole("columnheader", { name: "Revenue" })).toBeTruthy();
  });

  it("draws the per-day chart and its table for a week", () => {
    renderView({ kind: "range", data: rangeData() }, "week");
    expect(screen.getByRole("img", { name: /Revenue by day\. Highest: Fri 25 Dec/ })).toBeTruthy();
    const table = screen.getByRole("table", { name: "Revenue by day (RON)" });
    expect(within(table).getAllByRole("row")).toHaveLength(8);
  });

  it("lists the top items", () => {
    renderView({ kind: "day", data: dayData() });
    const top = screen.getByRole("region", { name: "Top 5 items" });
    expect(
      within(top)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Lemonade9", "Tiramisu3"]);
  });

  it("shows the empty state, with the tables still shown, when nothing is closed", () => {
    renderView({ kind: "day", data: dayData({ blocks: [] }) });
    expect(screen.getByText("No closed bills yet today.")).toBeTruthy();
    expect(screen.getByText("4 of 20")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("uses a different empty text for a past day and for a period", () => {
    renderView({
      kind: "day",
      data: dayData({ day: "2026-12-24", isToday: false, blocks: [] }),
    });
    expect(screen.getByText("No closed bills on this day.")).toBeTruthy();
    cleanup();
    renderView({ kind: "range", data: rangeData({ blocks: [] }) }, "week");
    expect(screen.getByText("No closed bills in this period.")).toBeTruthy();
  });

  it("shows 'On the Full plan' for week and month on Service, without data", () => {
    renderView({ kind: "locked-full" }, "week", false);
    expect(screen.getByRole("heading", { name: "On the Full plan" })).toBeTruthy();
    expect(screen.queryByText("Revenue")).toBeNull();
    // the tabs stay, and the locked ones say so in text
    const tabs = within(screen.getByRole("navigation", { name: "Period" }));
    expect(tabs.getByRole("link", { name: /Week/ }).textContent).toContain("(Full plan)");
    expect(tabs.getByRole("link", { name: /Month/ }).textContent).toContain("(Full plan)");
    expect(tabs.getByRole("link", { name: "Today" }).textContent).not.toContain("(Full plan)");
  });

  it("marks Week and Month as Full plan on Today when the plan lacks stats_full", () => {
    renderView({ kind: "day", data: dayData() }, "today", false);
    const tabs = within(screen.getByRole("navigation", { name: "Period" }));
    expect(tabs.getByRole("link", { name: "Week (Full plan)" })).toBeTruthy();
    expect(tabs.getByRole("link", { name: "Month (Full plan)" })).toBeTruthy();
    expect(tabs.getByRole("link", { name: "Today" })).toBeTruthy();
  });

  it("has no Full plan marker on the Full plan", () => {
    renderView({ kind: "day", data: dayData() });
    expect(screen.queryByText("(Full plan)")).toBeNull();
  });

  it("shows 'Not in your plan' on Menu with no tabs, no numbers and links to the rest", () => {
    render(
      <StatsView
        tab="today"
        state={{ kind: "locked-stats", feature: "stats_basic", plan: "service" }}
        links={[
          { href: "/manage/menu", label: "Menu" },
          { href: "/manage/settings", label: "Settings" },
          { href: "/manage/staff", label: "Staff" },
        ]}
        currentHref="?"
        fullPlan={false}
      />,
    );
    expect(screen.getByRole("heading", { name: "Not in your plan" })).toBeTruthy();
    expect(screen.getByText(/included in the Service plan and above/)).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Period" })).toBeNull();
    const go = within(screen.getByRole("navigation", { name: "Go to" }));
    expect(go.getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Menu",
      "Settings",
      "Staff",
    ]);
  });

  it("explains an invalid date or period and links back to today", () => {
    renderView({ kind: "invalid" });
    expect(screen.getByRole("heading", { name: "That date or period is not valid" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to today" })).toBeTruthy();
  });
});
