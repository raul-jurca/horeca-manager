// @vitest-environment jsdom
import { ACTION_GROUPS, encodeActivityCursor } from "@repo/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { defaultActivityForm } from "@/lib/domain/activity";
import { RON, makeActivityRow } from "@/lib/domain/activity/fixtures";
import type { ActivityFeedData, OrderTimelineData } from "@/lib/manage/activity";
import { ActivityLocked, ActivityView } from "./ActivityView";
import { OrderTimelineView } from "./OrderTimelineView";

afterEach(cleanup);

const BUC = "Europe/Bucharest";
const NOW = new Date("2026-12-25T10:00:00Z");
const TABLE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ORDER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function data(over: Partial<ActivityFeedData> = {}): ActivityFeedData {
  return {
    rows: [makeActivityRow()],
    next: null,
    paged: false,
    form: defaultActivityForm(BUC, NOW),
    reset: false,
    filtered: false,
    options: {
      tables: [
        { id: TABLE, label: "T4", archived: false },
        { id: "x", label: "T9", archived: true },
      ],
      staff: [{ id: "u1", label: "Ana Pop" }],
      groups: ACTION_GROUPS,
    },
    timezone: BUC,
    format: RON,
    hasBookings: true,
    hasQueue: true,
    nowIso: NOW.toISOString(),
    ...over,
  };
}
const view = (d: ActivityFeedData) =>
  render(
    <ActivityView
      data={d}
      pageHref="/r/bistro/manage/activity"
      orderBase="/r/bistro/manage/activity/orders"
    />,
  );

describe("ActivityView entries", () => {
  it("shows time in the restaurant zone, person with role, words, table and order link", () => {
    view(data());
    expect(screen.getByRole("heading", { level: 2, name: "Thu 24 Dec 2026" })).toBeTruthy();
    const item = screen.getByRole("listitem");
    expect(within(item).getByText("21:32")).toBeTruthy();
    expect(within(item).getByText("Ana Pop")).toBeTruthy();
    expect(within(item).getByText("Waiter")).toBeTruthy();
    expect(within(item).getByText("Opened the order")).toBeTruthy();
    expect(within(item).getByText("Table T4")).toBeTruthy();
    const link = within(item).getByRole("link", { name: "Open the history of order #58" });
    expect(link.getAttribute("href")).toBe(`/r/bistro/manage/activity/orders/${ORDER}`);
  });

  it("applies the actor display rules", () => {
    const base = { actor_user_id: null, actor_name: null, actor_role: null, actor_active: null };
    view(
      data({
        rows: [
          makeActivityRow({ id: "1", actor_active: false }),
          makeActivityRow({ id: "2", actor_name: null, actor_role: null, actor_active: false }),
          makeActivityRow({ id: "3", ...base, actor_kind: "admin" }),
          makeActivityRow({ id: "4", ...base, actor_kind: "system" }),
          makeActivityRow({
            id: "5",
            ...base,
            actor_kind: "guest",
            source: "queue",
            action: "joined",
          }),
        ],
      }),
    );
    const items = screen.getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("Ana Pop (former staff)");
    expect(items[1]?.textContent).toContain("Former staff");
    expect(items[1]?.textContent).not.toContain("(former staff)");
    expect(items[2]?.textContent).toContain("Platform admin");
    expect(items[3]?.textContent).toContain("System");
    expect(items[4]?.textContent).toContain("Guest");
  });

  it("marks a void with an icon and text, not colour alone", () => {
    view(
      data({
        rows: [
          makeActivityRow({
            action: "line_voided",
            summary: { name: "Cake", quantity: 1, reason: "Spoiled" },
          }),
        ],
      }),
    );
    const item = screen.getByRole("listitem");
    expect(item.textContent).toContain("Needs a look");
    expect(item.textContent).toContain("Voided line Cake (Spoiled)");
    expect(item.querySelector("svg")).not.toBeNull();
  });

  it("shows an order number without a link when the row has no order id", () => {
    view(data({ rows: [makeActivityRow({ order_id: null, order_number: 7 })] }));
    expect(screen.queryByRole("link", { name: /history of order/ })).toBeNull();
    expect(screen.getByText("Order #7")).toBeTruthy();
  });
});

describe("ActivityView states and paging", () => {
  it("shows the empty state, wording differing with filters", () => {
    const { unmount } = view(data({ rows: [] }));
    expect(screen.getByText("No activity for these filters")).toBeTruthy();
    expect(screen.getByText("Nothing has happened in the last 7 days.")).toBeTruthy();
    unmount();
    view(data({ rows: [], filtered: true }));
    expect(screen.getByText("Try a wider date range or fewer filters.")).toBeTruthy();
  });

  it("says so when the filters were reset", () => {
    view(data({ reset: true }));
    expect(screen.getByRole("alert").textContent).toContain("Those filters aren't valid");
  });

  it("Load more is a link to the next keyset page, keeping the filters", () => {
    const next = {
      t: "2026-12-24T19:32:00.123456+00:00",
      s: "activity" as const,
      id: "0000000000000000042",
    };
    view(data({ next, form: { ...defaultActivityForm(BUC, NOW), order: "58" }, filtered: true }));
    const more = screen.getByRole("link", { name: "Load 50 more" });
    const url = new URLSearchParams(more.getAttribute("href")?.split("?")[1]);
    expect(more.getAttribute("href")).toMatch(/^\/r\/bistro\/manage\/activity\?/);
    expect(url.get("order")).toBe("58");
    expect(url.get("cursor")).toBe(encodeActivityCursor(next));
  });

  it("has no Load more on the last page, and a way back on an older page", () => {
    view(data({ paged: true }));
    expect(screen.queryByRole("link", { name: "Load 50 more" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Back to the newest entries" }).getAttribute("href"),
    ).toBe("/r/bistro/manage/activity");
  });

  it("shows the Not in your plan card", () => {
    render(<ActivityLocked plan="service" />);
    expect(screen.getByRole("heading", { name: "Not in your plan" })).toBeTruthy();
    expect(screen.getByText(/Service plan and above/)).toBeTruthy();
  });
});

describe("ActivityFilters", () => {
  it("labels every field, ticks every group by default and lists archived tables", () => {
    view(data());
    for (const name of [/^From/, /^To/, "Table", "Order number", "Staff member"]) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes).toHaveLength(7);
    expect(boxes.every((b) => b.checked)).toBe(true);
    expect(screen.getByRole("option", { name: "T9 (archived)" })).toBeTruthy();
    expect((screen.getByLabelText(/^From/) as HTMLInputElement).value).toBe("2026-12-19");
    expect((screen.getByLabelText(/^To/) as HTMLInputElement).value).toBe("2026-12-25");
    expect(screen.queryByRole("link", { name: "Reset filters" })).toBeNull();
  });

  it("reflects the URL's filters and offers Reset", () => {
    view(
      data({
        filtered: true,
        form: { ...defaultActivityForm(BUC, NOW), table: TABLE, order: "58", groups: ["orders"] },
      }),
    );
    expect((screen.getByLabelText("Table") as HTMLSelectElement).value).toBe(TABLE);
    expect((screen.getByLabelText("Order number") as HTMLInputElement).value).toBe("58");
    expect((screen.getByRole("checkbox", { name: "Orders" }) as HTMLInputElement).checked).toBe(
      true,
    );
    expect((screen.getByRole("checkbox", { name: "Lines" }) as HTMLInputElement).checked).toBe(
      false,
    );
    expect(screen.getByRole("link", { name: "Reset filters" }).getAttribute("href")).toBe(
      "/r/bistro/manage/activity",
    );
  });

  it("marks Bookings and Queue as Full plan only on Service", () => {
    view(data({ hasBookings: false, hasQueue: false }));
    expect(
      screen.getByRole("checkbox", { name: /Bookings/ }).closest("label")?.textContent,
    ).toContain("Full plan only");
    expect(
      screen.getByRole("checkbox", { name: "Orders" }).closest("label")?.textContent,
    ).not.toContain("Full plan");
  });
});

describe("OrderTimelineView", () => {
  const timeline = (over: Partial<OrderTimelineData> = {}): OrderTimelineData => ({
    order: {
      id: ORDER,
      number: 58,
      status: "closed",
      table_id: TABLE,
      table_label: "T4",
      opened_at: "2026-12-24T18:00:00.000Z",
      closed_at: "2026-12-24T19:40:00.000Z",
    },
    rows: [
      makeActivityRow({ id: "1", occurred_at: "2026-12-24T18:00:00.000Z" }),
      makeActivityRow({ id: "2", occurred_at: "2026-12-24T19:40:00.000Z", action: "order_closed" }),
    ],
    truncated: false,
    timezone: BUC,
    format: RON,
    ...over,
  });

  it("lists the entries in the given (oldest first) order, with the order header", () => {
    render(<OrderTimelineView data={timeline()} backHref="/r/bistro/manage/activity" />);
    expect(screen.getByRole("heading", { level: 1, name: /Order #58/ })).toBeTruthy();
    expect(screen.getByText("Closed")).toBeTruthy();
    expect(screen.getAllByText("Table T4").length).toBeGreaterThan(0);
    const items = screen.getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("Opened the order");
    expect(items[1]?.textContent).toContain("Closed the order");
    expect(screen.queryByRole("link", { name: /history of order/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Back to activity/ }).getAttribute("href")).toBe(
      "/r/bistro/manage/activity",
    );
    expect(screen.queryByText(/more than 500/)).toBeNull();
  });

  it("says when it is truncated, and when empty", () => {
    const { unmount } = render(
      <OrderTimelineView data={timeline({ truncated: true })} backHref="/x" />,
    );
    expect(screen.getByRole("status").textContent).toContain("more than 500 entries");
    unmount();
    render(<OrderTimelineView data={timeline({ rows: [] })} backHref="/x" />);
    expect(screen.getByText("No entries for this order.")).toBeTruthy();
  });
});
