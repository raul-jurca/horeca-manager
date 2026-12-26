// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AdminUsageRow } from "@repo/shared";
import { UsageView, UsageWindowSwitch } from "./UsageView";

const ID = "10000000-0000-0000-0000-000000000093";

function usageRow(over: Partial<AdminUsageRow> = {}): AdminUsageRow {
  return {
    tenant_id: ID,
    slug: "e2e-format",
    name: "E2E Format",
    created_at: "2026-12-29T10:00:00+00:00",
    plan_code: "full",
    is_demo: false,
    active: true,
    complimentary: false,
    billing_state: "ok",
    orders: 3,
    revenue: { RON: 123450, EUR: 500 },
    reservations: 2,
    queue_joins: 4,
    outbox_messages: 6,
    outbox_by_status: { held: 4, sent: 2 },
    active_staff: 3,
    max_staff: 5,
    menu_items: 12,
    tables: 8,
    last_activity_at: "2027-01-12T14:05:00+00:00",
    ...over,
  };
}

function value(term: string): HTMLElement {
  const dt = screen.getByText(term, { selector: "dt" });
  return dt.nextElementSibling as HTMLElement;
}

describe("UsageView", () => {
  it("shows the counts, staff against the limit and the last activity", () => {
    render(<UsageView usage={usageRow()} days={30} />);
    expect(value("Closed orders").textContent).toBe("3");
    expect(value("Reservations").textContent).toBe("2");
    expect(value("Queue joins").textContent).toBe("4");
    expect(value("Active staff").textContent).toBe("3 of 5");
    expect(value("Menu items").textContent).toBe("12");
    expect(value("Tables").textContent).toBe("8");
    expect(value("Outbox messages").textContent).toContain("held 4, sent 2");
    expect(value("Last activity").textContent).toBe("12 Jan 2027, 14:05 UTC");
    expect(value("Status").textContent).toBe("Active");
  });

  it("shows one revenue line per currency, each with its ISO code, and no total", () => {
    render(<UsageView usage={usageRow()} days={7} />);
    const lines = within(value("Revenue")).getAllByRole("listitem");
    expect(lines.map((l) => l.textContent)).toEqual(["5.00\u00a0EUR", "1,234.50\u00a0RON"]);
  });

  it("reads '(no limit)' for an unlimited plan", () => {
    render(<UsageView usage={usageRow({ max_staff: null })} days={30} />);
    expect(value("Active staff").textContent).toBe("3 (no limit)");
  });

  it("says so when there is no revenue and no activity, and labels a deactivated restaurant in text", () => {
    render(
      <UsageView
        usage={usageRow({
          revenue: {},
          last_activity_at: null,
          outbox_messages: 0,
          outbox_by_status: {},
          active: false,
        })}
        days={90}
      />,
    );
    expect(value("Revenue").textContent).toBe("No revenue in this period");
    expect(value("Last activity").textContent).toBe("No activity yet");
    expect(value("Status").textContent).toBe("Deactivated");
    expect(value("Outbox messages").textContent).toBe("0");
  });
});

describe("UsageWindowSwitch", () => {
  it("links the three windows and marks the current one", () => {
    render(<UsageWindowSwitch tenantId={ID} days={7} />);
    const nav = screen.getByRole("navigation", { name: "Period" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      `/admin/tenants/${ID}/usage?days=7`,
      `/admin/tenants/${ID}/usage?days=30`,
      `/admin/tenants/${ID}/usage?days=90`,
    ]);
    expect(links.map((l) => l.getAttribute("aria-current"))).toEqual(["page", null, null]);
  });
});
