// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminTenantBillingDetail } from "@repo/shared";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
const setTenantBilling = vi.fn();
const markTenantPaid = vi.fn();
const setTenantActive = vi.fn();
const getTenantDeactivationImpact = vi.fn();
vi.mock("@/app/admin/tenants/billing-actions", () => ({
  setTenantBilling: (...a: unknown[]) => setTenantBilling(...a),
  markTenantPaid: (...a: unknown[]) => markTenantPaid(...a),
  setTenantActive: (...a: unknown[]) => setTenantActive(...a),
  getTenantDeactivationImpact: (...a: unknown[]) => getTenantDeactivationImpact(...a),
}));
vi.mock("@/app/admin/actions", () => ({ adminSignOut: vi.fn() }));

import { BillingBadge } from "./BillingBadge";
import { BillingForm } from "./BillingForm";
import { BillingSummary } from "./BillingSummary";
import { DeactivationSection } from "./DeactivationSection";
import { MarkPaidControl } from "./MarkPaidControl";
import { TenantShell } from "./TenantShell";
import { TenantSearch } from "./TenantSearch";
import { tenantRow } from "./fixtures";
import { TenantList } from "./TenantList";

const T = "10000000-0000-0000-0000-000000000093";
const ADMIN = "55555555-5555-4555-8555-555555555555";

const billing = (over: Partial<AdminTenantBillingDetail> = {}): AdminTenantBillingDetail => ({
  id: T,
  slug: "e2e-format",
  name: "E2E Format",
  created_at: "2026-12-29T10:00:00+00:00",
  billing_period: "monthly",
  next_billing_on: "2027-01-31",
  billing_anchor_day: 31,
  complimentary: false,
  deactivated_at: null,
  billing_state: "ok",
  billing_days: 20,
  last_paid_at: null,
  last_paid_by: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("BillingBadge", () => {
  it("says the state in words with an icon, and nothing for ok", () => {
    const { container, rerender } = render(<BillingBadge state="overdue" days={3} />);
    expect(screen.getByText("Overdue by 3 days")).toBeTruthy();
    expect(container.querySelector("svg")).not.toBeNull();
    rerender(<BillingBadge state="due_soon" days={0} />);
    expect(screen.getByText("Due today")).toBeTruthy();
    rerender(<BillingBadge state="not_set" days={null} />);
    expect(screen.getByText("Billing not set")).toBeTruthy();
    rerender(<BillingBadge state="ok" days={20} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("BillingSummary", () => {
  const viewer = { userId: ADMIN, email: "me@platform.test" };

  it("shows the period, the date, the badge, the anchor day and 'Never marked paid'", () => {
    render(
      <BillingSummary
        billing={billing({ billing_state: "due_soon", billing_days: 2 })}
        viewer={viewer}
      />,
    );
    expect(screen.getByText("Due in 2 days")).toBeTruthy();
    expect(screen.getByText("Monthly")).toBeTruthy();
    expect(screen.getByText("31 Jan 2027")).toBeTruthy();
    expect(screen.getByText("Bills on day 31")).toBeTruthy();
    expect(screen.getByTestId("last-paid").textContent).toBe("Never marked paid");
  });

  it("names the viewer as 'you' and any other admin as another platform admin", () => {
    const { rerender } = render(
      <BillingSummary
        billing={billing({ last_paid_at: "2027-01-05T10:00:00+00:00", last_paid_by: ADMIN })}
        viewer={viewer}
      />,
    );
    expect(screen.getByTestId("last-paid").textContent).toBe(
      "Last marked paid: 5 Jan 2027, 10:00 UTC by you (me@platform.test)",
    );
    rerender(
      <BillingSummary
        billing={billing({
          last_paid_at: "2027-01-05T10:00:00+00:00",
          last_paid_by: "66666666-6666-4666-8666-666666666666",
        })}
        viewer={viewer}
      />,
    );
    expect(screen.getByTestId("last-paid").textContent).toContain("by another platform admin");
  });

  it("shows only the Complimentary note for a complimentary restaurant", () => {
    render(
      <BillingSummary
        billing={billing({
          complimentary: true,
          billing_period: null,
          next_billing_on: null,
          billing_anchor_day: null,
          billing_state: "complimentary",
          billing_days: null,
        })}
        viewer={viewer}
      />,
    );
    expect(screen.getAllByText(/Complimentary/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Next billing date")).toBeNull();
  });
});

describe("BillingForm", () => {
  const unset = { billing_period: null, next_billing_on: null, complimentary: false } as const;
  const form = (b: Parameters<typeof BillingForm>[0]["billing"] = unset) =>
    render(<BillingForm tenantId={T} billing={b} today="2027-03-10" />);
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save billing" }));

  it("labels every field and starts with Save off while nothing changed", () => {
    form();
    expect(screen.getByLabelText("Period")).toBeTruthy();
    expect(screen.getByLabelText("Next billing date")).toBeTruthy();
    expect(screen.getByRole("switch", { name: /Complimentary/ })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Save billing" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("previews the date after paying and the status the typed date gives", () => {
    form();
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "monthly" } });
    fireEvent.change(screen.getByLabelText("Next billing date"), {
      target: { value: "2027-03-13" },
    });
    expect(screen.getByTestId("billing-preview").textContent).toBe(
      "Next after paying: 13 Apr 2027 · Status: Due in 3 days",
    );
  });

  it("keeps the month-end anchor in the preview: 31 Jan monthly gives 28 Feb", () => {
    form();
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "monthly" } });
    fireEvent.change(screen.getByLabelText("Next billing date"), {
      target: { value: "2027-01-31" },
    });
    expect(screen.getByTestId("billing-preview").textContent).toContain("28 Feb 2027");
  });

  it("saves a period and a date together", async () => {
    setTenantBilling.mockResolvedValue({ ok: true, data: {} });
    form();
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "yearly" } });
    fireEvent.change(screen.getByLabelText("Next billing date"), {
      target: { value: "2027-06-01" },
    });
    save();
    await waitFor(() =>
      expect(setTenantBilling).toHaveBeenCalledWith({
        tenant_id: T,
        complimentary: false,
        billing_period: "yearly",
        next_billing_on: "2027-06-01",
      }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(screen.getByRole("status").textContent).toContain("Billing saved.");
  });

  it("will not save a period without a date, and says why", () => {
    form();
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "monthly" } });
    expect(screen.getByRole("alert").textContent).toContain("Set a period and a date together");
    expect(
      (screen.getByRole("button", { name: "Save billing" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(setTenantBilling).not.toHaveBeenCalled();
  });

  it("turning Complimentary on hides and clears the period and the date", async () => {
    setTenantBilling.mockResolvedValue({ ok: true, data: {} });
    form({ billing_period: "monthly", next_billing_on: "2027-01-31", complimentary: false });
    fireEvent.click(screen.getByRole("switch", { name: /Complimentary/ }));
    expect(screen.queryByLabelText("Period")).toBeNull();
    expect(screen.queryByLabelText("Next billing date")).toBeNull();
    save();
    await waitFor(() =>
      expect(setTenantBilling).toHaveBeenCalledWith({
        tenant_id: T,
        complimentary: true,
        billing_period: null,
        next_billing_on: null,
      }),
    );
  });

  it("shows an error from the action as an alert with the word Error", async () => {
    setTenantBilling.mockResolvedValue({ ok: false, error: "forbidden" });
    form({ billing_period: "monthly", next_billing_on: "2027-01-31", complimentary: false });
    fireEvent.change(screen.getByLabelText("Next billing date"), {
      target: { value: "2027-02-01" },
    });
    save();
    expect((await screen.findByRole("alert")).textContent).toContain("Error:");
  });
});

describe("MarkPaidControl", () => {
  const set = {
    billing_period: "monthly",
    next_billing_on: "2027-01-31",
    billing_anchor_day: 31,
    complimentary: false,
  } as const;

  it("is off with a reason when there is no billing to advance", () => {
    render(
      <MarkPaidControl
        tenantId={T}
        billing={{ ...set, billing_period: null, next_billing_on: null, billing_anchor_day: null }}
      />,
    );
    const button = screen.getByRole("button", { name: "Mark as paid" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("Set a period and a date first.")).toBeTruthy();
  });

  it("asks first, naming the new date (month-end clamped), and sends the date it showed", async () => {
    markTenantPaid.mockResolvedValue({
      ok: true,
      data: { ...set, next_billing_on: "2027-02-28" },
    });
    render(<MarkPaidControl tenantId={T} billing={set} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as paid" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("from 31 Jan 2027 to 28 Feb 2027");
    expect(markTenantPaid).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, mark as paid" }));
    await waitFor(() =>
      expect(markTenantPaid).toHaveBeenCalledWith({
        tenant_id: T,
        expected_next_billing_on: "2027-01-31",
      }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(screen.getByRole("status").textContent).toContain("Next billing date: 28 Feb 2027");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Cancel closes the dialog without a call", () => {
    render(<MarkPaidControl tenantId={T} billing={set} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as paid" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(markTenantPaid).not.toHaveBeenCalled();
  });

  it("tells the admin to reload on a stale date", async () => {
    markTenantPaid.mockResolvedValue({ ok: false, error: "stale_billing" });
    render(<MarkPaidControl tenantId={T} billing={set} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as paid" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Yes, mark as paid" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("The billing date changed");
  });
});

describe("DeactivationSection", () => {
  const tenant = { id: T, name: "Run Xyz", is_demo: false };
  const impact = { open_orders: 2, upcoming_bookings: 5, waiting_queue: 1, active_staff: 4 };

  it("shows the four counts in the confirmation and deactivates with the reason", async () => {
    getTenantDeactivationImpact.mockResolvedValue({ ok: true, data: impact });
    setTenantActive.mockResolvedValue({
      ok: true,
      data: { deactivated_at: "2027-01-05T10:00:00+00:00" },
    });
    render(<DeactivationSection tenant={tenant} deactivatedAt={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Deactivate restaurant" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Deactivate Run Xyz?");
    await waitFor(() =>
      expect(within(dialog).getByTestId("impact-open_orders").textContent).toBe("2"),
    );
    expect(within(dialog).getByTestId("impact-upcoming_bookings").textContent).toBe("5");
    expect(within(dialog).getByTestId("impact-waiting_queue").textContent).toBe("1");
    expect(within(dialog).getByTestId("impact-active_staff").textContent).toBe("4");
    expect(dialog.textContent).toContain("Nothing is cancelled and no message is sent");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: "asked to pause" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, deactivate" }));
    await waitFor(() =>
      expect(setTenantActive).toHaveBeenCalledWith({
        tenant_id: T,
        active: false,
        reason: "asked to pause",
      }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("can still deactivate when the counts fail to load, and says so", async () => {
    getTenantDeactivationImpact.mockResolvedValue({ ok: false, error: "unavailable" });
    render(<DeactivationSection tenant={tenant} deactivatedAt={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Deactivate restaurant" }));
    expect((await screen.findByText(/counts could not be loaded/)).textContent).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yes, deactivate" })).toBeTruthy();
  });

  it("keeps the restaurant active on Cancel", async () => {
    getTenantDeactivationImpact.mockResolvedValue({ ok: true, data: impact });
    render(<DeactivationSection tenant={tenant} deactivatedAt={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Deactivate restaurant" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it active" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(setTenantActive).not.toHaveBeenCalled();
  });

  it("offers Reactivate for a deactivated restaurant, with its date, and no Deactivate", async () => {
    setTenantActive.mockResolvedValue({ ok: true, data: { deactivated_at: null } });
    render(<DeactivationSection tenant={tenant} deactivatedAt="2027-01-05T10:00:00+00:00" />);
    expect(screen.getByText("Deactivated on 5 Jan 2027")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Deactivate restaurant" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reactivate restaurant" }));
    await waitFor(() =>
      expect(setTenantActive).toHaveBeenCalledWith({
        tenant_id: T,
        active: true,
        reason: undefined,
      }),
    );
  });

  it("has no button for the demo restaurant, and says why", () => {
    render(<DeactivationSection tenant={{ ...tenant, is_demo: true }} deactivatedAt={null} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("The demo restaurant cannot be deactivated.")).toBeTruthy();
  });

  it("shows the refusal of the database", async () => {
    getTenantDeactivationImpact.mockResolvedValue({ ok: true, data: impact });
    setTenantActive.mockResolvedValue({ ok: false, error: "tenant_is_demo" });
    render(<DeactivationSection tenant={tenant} deactivatedAt={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Deactivate restaurant" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, deactivate" }));
    expect((await screen.findByRole("alert")).textContent).toContain("cannot be deactivated");
  });
});

describe("TenantShell", () => {
  const shell = (active: "details" | "billing" | "usage", deactivatedAt: string | null = null) =>
    render(
      <TenantShell
        email="a@platform.test"
        tenant={{ id: T, name: "Run Xyz", is_demo: false }}
        deactivatedAt={deactivatedAt}
        active={active}
      >
        <p>content</p>
      </TenantShell>,
    );

  it("has the Details, Billing and Usage tabs as links, and marks the current one", () => {
    shell("billing");
    const nav = screen.getByRole("navigation", { name: "Restaurant sections" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Details", `/admin/tenants/${T}`],
      ["Billing", `/admin/tenants/${T}/billing`],
      ["Usage", `/admin/tenants/${T}/usage`],
    ]);
    expect(within(nav).getByRole("link", { name: "Billing" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(
      within(nav).getByRole("link", { name: "Details" }).getAttribute("aria-current"),
    ).toBeNull();
    expect(screen.getByText("content")).toBeTruthy();
  });

  it("shows a Deactivated pill with the date next to the name", () => {
    shell("details", "2027-01-05T10:00:00+00:00");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Run Xyz");
    expect(screen.getByText("Deactivated 5 Jan 2027")).toBeTruthy();
  });
});

describe("TenantSearch filters", () => {
  it("has labelled Status and Billing selects, Active and All by default", () => {
    render(<TenantSearch query="" />);
    expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("active");
    expect((screen.getByLabelText("Billing") as HTMLSelectElement).value).toBe("all");
    expect(screen.queryByRole("link", { name: "Clear search" })).toBeNull();
    const status = screen.getByLabelText("Status") as HTMLSelectElement;
    expect([...status.options].map((o) => o.textContent)).toEqual(["Active", "Deactivated", "All"]);
    const bill = screen.getByLabelText("Billing") as HTMLSelectElement;
    expect([...bill.options].map((o) => o.textContent)).toEqual([
      "All",
      "Due soon",
      "Overdue",
      "Complimentary",
      "Not set",
    ]);
  });

  it("keeps the chosen filters, and offers to clear them", () => {
    render(<TenantSearch query="" status="deactivated" billing="overdue" />);
    expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("deactivated");
    expect((screen.getByLabelText("Billing") as HTMLSelectElement).value).toBe("overdue");
    expect(screen.getByRole("link", { name: "Clear search" })).toBeTruthy();
  });
});

describe("TenantList billing column and deactivated rows", () => {
  it("shows the billing badge and date of each row", () => {
    render(
      <TenantList
        tenants={[
          tenantRow({
            billing_period: "monthly",
            next_billing_on: "2027-03-13",
            billing_anchor_day: 13,
            billing_state: "due_soon",
            billing_days: 3,
          }),
        ]}
      />,
    );
    const row = screen.getByTestId("tenant-row-e2e-format");
    expect(within(row).getByText("Due in 3 days")).toBeTruthy();
    expect(within(row).getByText("13 Mar 2027")).toBeTruthy();
  });

  it("shows Complimentary and Billing not set as words", () => {
    render(
      <TenantList
        tenants={[
          tenantRow({ complimentary: true, billing_state: "complimentary" }),
          tenantRow({
            id: "20000000-0000-0000-0000-000000000001",
            slug: "other",
            billing_state: "not_set",
          }),
        ]}
      />,
    );
    expect(screen.getByText("Complimentary")).toBeTruthy();
    expect(screen.getByText("Billing not set")).toBeTruthy();
  });

  it("labels a deactivated row with the Deactivated pill", () => {
    render(<TenantList tenants={[tenantRow({ deactivated_at: "2027-01-05T10:00:00+00:00" })]} />);
    expect(
      within(screen.getByTestId("tenant-row-e2e-format")).getByText("Deactivated"),
    ).toBeTruthy();
  });

  it("says no restaurant matches the filters when a filter hides everything", () => {
    render(<TenantList tenants={[]} filtered />);
    expect(screen.getByText("No restaurants match these filters.")).toBeTruthy();
  });
});
