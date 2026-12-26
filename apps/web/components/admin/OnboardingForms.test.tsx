// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAuditRow, AdminInviteRow, AdminPlanUsageRow } from "@repo/shared";

const a = vi.hoisted(() => ({
  createTenant: vi.fn(),
  updateTenant: vi.fn(),
  deleteTenant: vi.fn(),
  inviteOwner: vi.fn(),
  revokeInvite: vi.fn(),
  reissueInvite: vi.fn(),
  sendInvite: vi.fn(),
  setTenantPlan: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/admin/tenants/actions", () => ({
  createTenant: (i: unknown) => a.createTenant(i),
  updateTenant: (i: unknown) => a.updateTenant(i),
  deleteTenant: (i: unknown) => a.deleteTenant(i),
  inviteOwner: (i: unknown) => a.inviteOwner(i),
  revokeInvite: (i: unknown) => a.revokeInvite(i),
  reissueInvite: (i: unknown) => a.reissueInvite(i),
  sendInvite: (i: unknown) => a.sendInvite(i),
  setTenantPlan: (i: unknown) => a.setTenantPlan(i),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: a.refresh }) }));

import { AuditList } from "./AuditList";
import { DeleteTenantSection } from "./DeleteTenantSection";
import { EditTenantForm } from "./EditTenantForm";
import { InvitesSection } from "./InvitesSection";
import { NewTenantForm } from "./NewTenantForm";
import { PlanForm } from "./PlanForm";

const T = "10000000-0000-0000-0000-000000000093";
const ZONES = ["Europe/Bucharest", "Europe/Paris", "UTC"];

beforeEach(() => {
  vi.clearAllMocks();
});

const change = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("NewTenantForm", () => {
  const renderForm = () =>
    render(<NewTenantForm timezones={ZONES} defaultTimezone="Europe/Bucharest" />);
  const submit = () => screen.getByRole("button", { name: /Create restaurant|Creating/ });

  it("defaults the timezone and currency, and leaves the plan unchosen", () => {
    renderForm();
    expect((screen.getByLabelText(/Timezone/) as HTMLSelectElement).value).toBe("Europe/Bucharest");
    expect((screen.getByLabelText(/Currency code/) as HTMLInputElement).value).toBe("RON");
    const plan = screen.getByLabelText(/^Plan/) as HTMLSelectElement;
    expect(plan.value).toBe("");
    expect([...plan.options].map((o) => o.textContent)).toEqual([
      "Choose a plan",
      "Menu",
      "Service",
      "Full",
    ]);
  });

  it("proposes a slug from the name and shows the live format hint", () => {
    renderForm();
    change(/^Name/, "Bistro La Mară");
    expect((screen.getByLabelText(/^Slug/) as HTMLInputElement).value).toBe("bistro-la-mara");
    expect(screen.getByText(/Valid\. The page will be at \/r\/bistro-la-mara/)).toBeTruthy();
  });

  it("explains a bad or reserved slug as text and stops proposing after an edit", () => {
    renderForm();
    change(/^Slug/, "Run_Xyz");
    expect(screen.getByText(/Use lowercase letters, digits and single hyphens/)).toBeTruthy();
    expect(screen.getByLabelText(/^Slug/).getAttribute("aria-invalid")).toBe("true");
    change(/^Slug/, "admin");
    expect(screen.getByText("That slug is reserved. Choose another one.")).toBeTruthy();
    change(/^Slug/, "e2e-run");
    expect(screen.getByText("That slug is reserved. Choose another one.")).toBeTruthy();
    change(/^Name/, "Other");
    expect((screen.getByLabelText(/^Slug/) as HTMLInputElement).value).toBe("e2e-run");
  });

  it("does not submit until a plan is chosen, and says why", () => {
    renderForm();
    change(/^Name/, "Run Xyz");
    fireEvent.click(submit());
    expect(a.createTenant).not.toHaveBeenCalled();
    expect(screen.getByText("Choose a plan.")).toBeTruthy();
  });

  it("submits the values; the action redirects, so nothing else happens on success", async () => {
    a.createTenant.mockResolvedValue(undefined);
    renderForm();
    change(/^Name/, "Run Xyz");
    change(/^Plan/, "menu");
    change(/Currency code/, "eur");
    fireEvent.click(submit());
    await waitFor(() => expect(a.createTenant).toHaveBeenCalled());
    expect(a.createTenant).toHaveBeenCalledWith({
      name: "Run Xyz",
      slug: "run-xyz",
      timezone: "Europe/Bucharest",
      currency: "EUR",
      plan_code: "menu",
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows slug_taken next to the slug field", async () => {
    a.createTenant.mockResolvedValue({ ok: false, error: "slug_taken" });
    renderForm();
    change(/^Name/, "Bistro");
    change(/^Plan/, "full");
    fireEvent.click(submit());
    await screen.findByText(/already exists/);
    expect(screen.getByLabelText(/^Slug/).getAttribute("aria-invalid")).toBe("true");
  });

  it("shows other errors under the form", async () => {
    a.createTenant.mockResolvedValue({ ok: false, error: "unavailable" });
    renderForm();
    change(/^Name/, "Bistro");
    change(/^Plan/, "full");
    fireEvent.click(submit());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Error:");
    expect(alert.textContent).toContain("not available");
  });

  it("refuses an unknown currency", () => {
    renderForm();
    change(/Currency code/, "XXX");
    expect(screen.getByText("Choose a code from the list.")).toBeTruthy();
  });
});

describe("EditTenantForm", () => {
  const tenant = { id: T, name: "Run Xyz", slug: "run-xyz", timezone: "Europe/Bucharest" };

  it("shows the slug as fixed text and starts with save off", () => {
    render(<EditTenantForm tenant={tenant} timezones={ZONES} />);
    expect(screen.getByText("run-xyz")).toBeTruthy();
    expect(screen.getByText(/slug cannot be changed/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("saves the name and timezone, announces it and refreshes", async () => {
    a.updateTenant.mockResolvedValue({ ok: true, data: { name: "New", timezone: "UTC" } });
    render(<EditTenantForm tenant={tenant} timezones={ZONES} />);
    fireEvent.change(screen.getByRole("textbox", { name: /^Name/ }), { target: { value: "New" } });
    change(/^Timezone/, "UTC");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Saved."));
    expect(a.updateTenant).toHaveBeenCalledWith({ tenant_id: T, name: "New", timezone: "UTC" });
    expect(a.refresh).toHaveBeenCalled();
  });

  it("refuses an empty name and shows an action error", async () => {
    render(<EditTenantForm tenant={tenant} timezones={ZONES} />);
    fireEvent.change(screen.getByRole("textbox", { name: /^Name/ }), { target: { value: "  " } });
    expect(
      (screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: /^Name/ }), { target: { value: "Fine" } });
    a.updateTenant.mockResolvedValue({ ok: false, error: "forbidden" });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("do not have access");
  });
});

describe("PlanForm", () => {
  const usage = (over: Partial<AdminPlanUsageRow>[] = []): AdminPlanUsageRow[] =>
    (
      [
        {
          plan_code: "menu",
          plan_name: "Menu",
          sort_order: 1,
          max_staff: 2,
          max_areas: 1,
          is_current: false,
        },
        {
          plan_code: "service",
          plan_name: "Service",
          sort_order: 2,
          max_staff: 10,
          max_areas: 5,
          is_current: false,
        },
        {
          plan_code: "full",
          plan_name: "Full",
          sort_order: 3,
          max_staff: null,
          max_areas: null,
          is_current: true,
        },
      ] as const
    ).map((p, i) => ({ ...p, staff_count: 3, area_count: 2, ...over[i] }));
  const tenant = { id: T, plan_code: "full" as const, is_demo: false };

  it("shows the current plan and use, with save off for the same plan", () => {
    render(<PlanForm tenant={tenant} usage={usage()} />);
    expect(screen.getByText("Current plan: Full")).toBeTruthy();
    expect(screen.getByText(/3 staff, 2 areas/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save plan" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("This is already the current plan.")).toBeTruthy();
  });

  it("lists every exceeded limit before saving, and still allows saving", () => {
    render(<PlanForm tenant={tenant} usage={usage()} />);
    change(/Change plan/, "menu");
    const status = screen.getByRole("alert");
    expect(status.textContent).toContain("Warning:");
    expect(status.textContent).toContain("Staff: 3 now, limit 2");
    expect(status.textContent).toContain("Areas: 2 now, limit 1");
    expect((screen.getByRole("button", { name: "Save plan" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("shows no warning within the limits", () => {
    render(<PlanForm tenant={tenant} usage={usage()} />);
    change(/Change plan/, "service");
    expect(screen.queryByText(/Warning:/)).toBeNull();
  });

  it("saves, announces the new plan and refreshes", async () => {
    a.setTenantPlan.mockResolvedValue({ ok: true, data: { plan_code: "service" } });
    render(<PlanForm tenant={tenant} usage={usage()} />);
    change(/Change plan/, "service");
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await screen.findByText("Plan changed to Service.");
    expect(a.setTenantPlan).toHaveBeenCalledWith({ tenant_id: T, plan_code: "service" });
    expect(a.refresh).toHaveBeenCalled();
  });

  it("shows an error from the action", async () => {
    a.setTenantPlan.mockResolvedValue({ ok: false, error: "not_found" });
    render(<PlanForm tenant={tenant} usage={usage()} />);
    change(/Change plan/, "menu");
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    expect((await screen.findByText(/does not exist/)).closest('[role="alert"]')).toBeTruthy();
  });

  it("notes that the demo restaurant's visitors can switch it again", () => {
    render(<PlanForm tenant={{ ...tenant, is_demo: true }} usage={usage()} />);
    expect(screen.getByText(/demo restaurant/)).toBeTruthy();
  });
});

describe("InvitesSection", () => {
  const invite = (over: Partial<AdminInviteRow>): AdminInviteRow => ({
    id: "20000000-0000-4000-8000-000000000001",
    tenant_id: T,
    email: "owner@run-xyz.test",
    role: "owner",
    invited_by: null,
    created_at: "2026-12-30T10:00:00+00:00",
    sent_at: null,
    expires_at: null,
    accepted_at: null,
    revoked_at: null,
    state: "open_unsent",
    ...over,
  });

  it("shows an empty state", () => {
    render(<InvitesSection tenantId={T} invites={[]} />);
    expect(screen.getByText("No invites yet.")).toBeTruthy();
  });

  it("labels each state with text, and offers only the actions that apply", () => {
    render(
      <InvitesSection
        tenantId={T}
        invites={[
          invite({ id: "20000000-0000-4000-8000-000000000001", state: "open_unsent" }),
          invite({
            id: "20000000-0000-4000-8000-000000000002",
            email: "sent@x.test",
            state: "open_sent",
            sent_at: "2027-01-01T00:00:00+00:00",
            expires_at: "2027-01-08T00:00:00+00:00",
          }),
          invite({
            id: "20000000-0000-4000-8000-000000000003",
            email: "acc@x.test",
            state: "accepted",
          }),
          invite({
            id: "20000000-0000-4000-8000-000000000004",
            email: "exp@x.test",
            state: "expired",
          }),
          invite({
            id: "20000000-0000-4000-8000-000000000005",
            email: "rev@x.test",
            state: "revoked",
          }),
        ]}
      />,
    );
    const items = within(screen.getByRole("list", { name: "Invites" })).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(within(items[0]!).getByText("Open, not sent yet")).toBeTruthy();
    expect(within(items[1]!).getByText("Open, expires 8 Jan 2027")).toBeTruthy();
    expect(within(items[2]!).getByText("Accepted")).toBeTruthy();
    expect(within(items[3]!).getByText("Expired")).toBeTruthy();
    expect(within(items[4]!).getByText("Revoked")).toBeTruthy();
    // Send/Resend + revoke + re-issue on open ones, re-issue only on expired, nothing on closed ones
    const names = (li: HTMLElement) =>
      within(li)
        .getAllByRole("button")
        .map((b) => b.textContent);
    expect(names(items[0]!)).toEqual(["Send", "Re-issue", "Revoke"]);
    expect(names(items[1]!)).toEqual(["Resend", "Re-issue", "Revoke"]);
    expect(within(items[1]!).getByText("Sent 1 Jan 2027")).toBeTruthy();
    expect(within(items[2]!).queryAllByRole("button")).toHaveLength(0);
    expect(
      within(items[3]!)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Re-issue"]);
    expect(within(items[4]!).queryAllByRole("button")).toHaveLength(0);
  });

  it("sends an invite by id, announces the expiry date and refreshes", async () => {
    a.sendInvite.mockResolvedValue({
      ok: true,
      data: { email: "owner@run-xyz.test", expires_at: "2027-01-08T00:00:00+00:00" },
    });
    render(<InvitesSection tenantId={T} invites={[invite({})]} />);
    fireEvent.click(screen.getByRole("button", { name: "Send invite to owner@run-xyz.test" }));
    await screen.findByText("Invite sent to owner@run-xyz.test. It is valid until 8 Jan 2027.");
    expect(a.sendInvite).toHaveBeenCalledWith({
      invite_id: "20000000-0000-4000-8000-000000000001",
    });
    expect(a.refresh).toHaveBeenCalled();
  });

  it("names the button Resend for a sent invite", () => {
    render(
      <InvitesSection
        tenantId={T}
        invites={[
          invite({
            state: "open_sent",
            sent_at: "2027-01-01T00:00:00+00:00",
            expires_at: "2027-01-08T00:00:00+00:00",
          }),
        ]}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Resend invite to owner@run-xyz.test" }),
    ).toBeTruthy();
  });

  it.each([
    ["invite_rate_limited", "5 times in the last hour"],
    ["email_failed", "could not be sent"],
    ["invite_demo_account", "demo account"],
  ] as const)("shows the %s error as an alert", async (error, text) => {
    a.sendInvite.mockResolvedValue({ ok: false, error });
    render(<InvitesSection tenantId={T} invites={[invite({})]} />);
    fireEvent.click(screen.getByRole("button", { name: /Send invite to/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Error:");
    expect(alert.textContent).toContain(text);
  });

  it("invites an owner, clears the field, announces it and refreshes", async () => {
    a.inviteOwner.mockResolvedValue({ ok: true, data: invite({ email: "new@x.test" }) });
    render(<InvitesSection tenantId={T} invites={[]} />);
    change(/Owner email/, "  New@X.test ");
    fireEvent.click(screen.getByRole("button", { name: "Invite owner" }));
    await screen.findByText("Invite stored for new@x.test.");
    expect(a.inviteOwner).toHaveBeenCalledWith({ tenant_id: T, email: "New@X.test" });
    expect((screen.getByLabelText(/Owner email/) as HTMLInputElement).value).toBe("");
    expect(a.refresh).toHaveBeenCalled();
  });

  it("refuses a malformed email without calling the action", () => {
    render(<InvitesSection tenantId={T} invites={[]} />);
    change(/Owner email/, "nope");
    fireEvent.click(screen.getByRole("button", { name: "Invite owner" }));
    expect(a.inviteOwner).not.toHaveBeenCalled();
    expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
  });

  it("shows invite_exists", async () => {
    a.inviteOwner.mockResolvedValue({ ok: false, error: "invite_exists" });
    render(<InvitesSection tenantId={T} invites={[]} />);
    change(/Owner email/, "a@b.co");
    fireEvent.click(screen.getByRole("button", { name: "Invite owner" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already an open invite");
  });

  it("revokes and re-issues with the invite id, naming the email for assistive tech", async () => {
    const row = invite({});
    a.revokeInvite.mockResolvedValue({ ok: true, data: row });
    a.reissueInvite.mockResolvedValue({ ok: true, data: row });
    render(<InvitesSection tenantId={T} invites={[row]} />);
    fireEvent.click(screen.getByRole("button", { name: "Revoke invite for owner@run-xyz.test" }));
    await screen.findByText("Invite for owner@run-xyz.test revoked.");
    expect(a.revokeInvite).toHaveBeenCalledWith({ invite_id: row.id });
    // The note appears before the transition ends; the buttons stay disabled until then.
    const reissue = await screen.findByRole("button", {
      name: "Re-issue invite for owner@run-xyz.test",
    });
    await waitFor(() => expect((reissue as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(reissue);
    await screen.findByText("Invite for owner@run-xyz.test re-issued.");
    expect(a.reissueInvite).toHaveBeenCalledWith({ invite_id: row.id });
  });

  it("shows invite_not_open and refreshes the list", async () => {
    a.revokeInvite.mockResolvedValue({ ok: false, error: "invite_not_open" });
    render(<InvitesSection tenantId={T} invites={[invite({})]} />);
    fireEvent.click(screen.getByRole("button", { name: /Revoke invite/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("no longer open");
    expect(a.refresh).toHaveBeenCalled();
  });
});

describe("AuditList", () => {
  const row = (over: Partial<AdminAuditRow>): AdminAuditRow => ({
    id: "30000000-0000-4000-8000-000000000001",
    admin_user_id: "55555555-5555-4555-8555-555555555555",
    action: "create_tenant",
    tenant_id: T,
    at: "2026-12-30T10:05:00+00:00",
    details: { plan_code: "menu" },
    ...over,
  });

  it("shows an empty state", () => {
    render(<AuditList rows={[]} />);
    expect(screen.getByText("No activity yet.")).toBeTruthy();
  });

  it("labels accept and promotion as the invitee, everything else as a platform admin", () => {
    render(
      <AuditList
        rows={[
          row({
            id: "30000000-0000-4000-8000-000000000011",
            action: "send_invite",
            details: { email: "o@x.test" },
          }),
          row({
            id: "30000000-0000-4000-8000-000000000012",
            action: "accept_invite",
            details: { email: "o@x.test", user_id: "u" },
          }),
          row({
            id: "30000000-0000-4000-8000-000000000013",
            action: "promote_to_owner",
            details: { role_from: "waiter", user_id: "u" },
          }),
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items[0]).toContain("Invite sent: o@x.test");
    expect(items[0]).toContain("by Platform admin");
    expect(items[1]).toContain("Invite accepted");
    expect(items[1]).toContain("by Invitee o@x.test");
    expect(items[1]).not.toContain("Platform admin");
    expect(items[2]).toContain("Member promoted to owner: waiter to owner");
    expect(items[2]).toContain("by Invitee");
  });

  it("describes each action in words with its time, never raw JSON", () => {
    render(
      <AuditList
        rows={[
          row({
            id: "30000000-0000-4000-8000-000000000002",
            action: "set_tenant_plan",
            details: { from: "menu", to: "service" },
          }),
          row({
            id: "30000000-0000-4000-8000-000000000003",
            action: "invite_owner",
            details: { email: "o@x.test", role: "owner" },
          }),
          row({
            id: "30000000-0000-4000-8000-000000000004",
            action: "something_new",
            details: { secret: "x" },
          }),
          row({}),
        ]}
      />,
    );
    expect(screen.getByText("Plan changed")).toBeTruthy();
    expect(screen.getByText(": menu to service")).toBeTruthy();
    expect(screen.getByText("Owner invited")).toBeTruthy();
    expect(screen.getByText(": o@x.test")).toBeTruthy();
    expect(screen.getByText("Change: something_new")).toBeTruthy();
    expect(screen.getByText("Restaurant created")).toBeTruthy();
    expect(screen.getAllByText("30 Dec 2026, 10:05 UTC").length).toBeGreaterThan(0);
    expect(screen.queryByText(/secret/)).toBeNull();
  });
});

describe("DeleteTenantSection", () => {
  const tenant = { id: T, name: "Run Xyz", is_demo: false };

  it("explains when deletion is possible and asks for confirmation first", () => {
    render(<DeleteTenantSection tenant={tenant} />);
    expect(screen.getByText(/Only an empty restaurant can be deleted/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete restaurant" }));
    expect(a.deleteTenant).not.toHaveBeenCalled();
    expect(screen.getByText("Delete Run Xyz?")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Keep it");
  });

  it("cancel goes back without deleting", () => {
    render(<DeleteTenantSection tenant={tenant} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete restaurant" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.getByRole("button", { name: "Delete restaurant" })).toBeTruthy();
    expect(a.deleteTenant).not.toHaveBeenCalled();
  });

  it("confirm deletes by id", async () => {
    a.deleteTenant.mockResolvedValue(undefined); // the action redirects on success
    render(<DeleteTenantSection tenant={tenant} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete restaurant" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    await waitFor(() => expect(a.deleteTenant).toHaveBeenCalledWith({ tenant_id: T }));
  });

  it("shows tenant_not_empty and closes the confirmation", async () => {
    a.deleteTenant.mockResolvedValue({ ok: false, error: "tenant_not_empty" });
    render(<DeleteTenantSection tenant={tenant} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete restaurant" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("not empty");
    expect(screen.getByRole("button", { name: "Delete restaurant" })).toBeTruthy();
  });

  it("the demo restaurant cannot be deleted, and says why", () => {
    render(<DeleteTenantSection tenant={{ ...tenant, is_demo: true }} />);
    expect(screen.getByText("The demo restaurant cannot be deleted.")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Delete restaurant" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
