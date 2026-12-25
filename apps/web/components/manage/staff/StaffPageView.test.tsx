// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STAFF_ACTION_ERRORS } from "@/lib/manage/staff-errors";
import { STAFF_COPY, staffErrorText } from "@/lib/copy/manage-staff";
import type { StaffPageData } from "@/lib/manage/staff";
import type { StaffMemberRow, StaffSummary } from "@repo/shared";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const a = vi.hoisted(() => ({
  invite: vi.fn(),
  resend: vi.fn(),
  revoke: vi.fn(),
  role: vi.fn(),
  active: vi.fn(),
  remove: vi.fn(),
  name: vi.fn(),
}));
vi.mock("@/app/r/[tenant]/manage/staff/actions", () => ({
  inviteStaffAction: a.invite,
  resendStaffInviteAction: a.resend,
  revokeStaffInviteAction: a.revoke,
  setMemberRoleAction: a.role,
  setMemberActiveAction: a.active,
  removeMemberAction: a.remove,
  setMemberNameAction: a.name,
}));

import { StaffPageView } from "./StaffPageView";

const NOW = "2027-01-10T12:00:00Z";
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const member = (
  n: number,
  role: StaffMemberRow["role"],
  extra: Partial<StaffMemberRow> = {},
): StaffMemberRow => ({
  member_id: id(n),
  user_id: id(n + 5),
  display_name: `Person ${n}`,
  email: `p${n}@x.test`,
  role,
  active: true,
  last_seen_at: "2027-01-10T11:35:00Z",
  joined_at: "2026-12-01T00:00:00Z",
  is_self: false,
  ...extra,
});

function data(
  over: Omit<Partial<StaffPageData>, "summary"> & { summary?: Partial<StaffSummary> } = {},
) {
  return {
    tenant: { id: id(9), slug: "bistro", name: "Bistro", is_demo: false },
    viewerRole: "owner",
    members: [
      member(1, "owner", { is_self: true, display_name: "Olga Owner" }),
      member(2, "manager"),
      member(3, "waiter", { active: false, last_seen_at: null }),
    ],
    invites: [],
    ...over,
    summary: {
      plan_code: "full",
      is_demo: false,
      max_staff: 5,
      active_members: 2,
      open_invites: 0,
      invitable_roles: ["manager", "host", "waiter"],
      ...over.summary,
    },
  } as StaffPageData;
}

const view = (d: StaffPageData) => render(<StaffPageView data={d} nowIso={NOW} />);
const options = (el: HTMLElement) =>
  within(el)
    .getAllByRole("option")
    .map((o) => o.textContent);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("members", () => {
  it("shows role and status as words, last active and a self marker", () => {
    view(data());
    expect(screen.getByText("You")).toBeTruthy();
    expect(screen.getAllByText("Active").length).toBe(2);
    expect(screen.getByText("Off")).toBeTruthy();
    expect(screen.getAllByText("Last active: 25 min ago").length).toBe(2);
    expect(screen.getByText("Last active: Never")).toBeTruthy();
  });

  it("gives the owner role choices without owner, and no controls on self or an owner", () => {
    view(data());
    expect(options(screen.getByLabelText("Role of Person 2"))).toEqual([
      "Manager",
      "Host",
      "Waiter",
    ]);
    expect(screen.queryByLabelText("Role of Olga Owner")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Remove/ }).length).toBe(2);
  });

  it("gives a manager host and waiter only, and no controls on a manager", () => {
    view(data({ viewerRole: "manager", members: [member(2, "manager"), member(3, "waiter")] }));
    expect(screen.queryByLabelText("Role of Person 2")).toBeNull();
    expect(options(screen.getByLabelText("Role of Person 3"))).toEqual(["Host", "Waiter"]);
  });

  it("on the Menu plan only manager is offered (the current role stays visible)", () => {
    view(data({ summary: { invitable_roles: ["manager"] } }));
    expect(options(screen.getByLabelText("Role of Person 3"))).toEqual(["Waiter", "Manager"]);
    expect(options(screen.getByLabelText("Role"))).toEqual(["Manager"]);
  });

  it("changes a role at once and refreshes", async () => {
    a.role.mockResolvedValue({ ok: true, data: {} });
    view(data());
    fireEvent.change(screen.getByLabelText("Role of Person 2"), { target: { value: "host" } });
    await waitFor(() =>
      expect(a.role).toHaveBeenCalledWith("bistro", { member_id: id(2), role: "host" }),
    );
    expect((await screen.findByRole("status")).textContent).toContain("Person 2 is now Host.");
    expect(refresh).toHaveBeenCalled();
  });

  it("asks before turning off, then does it", async () => {
    a.active.mockResolvedValue({ ok: true, data: {} });
    view(data());
    fireEvent.click(screen.getByRole("button", { name: /Turn off Person 2/ }));
    expect(a.active).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "Turn off Person 2?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Turn off" }));
    await waitFor(() =>
      expect(a.active).toHaveBeenCalledWith("bistro", { member_id: id(2), active: false }),
    );
  });

  it("offers Turn on for a turned-off member and removes only after confirming", async () => {
    a.remove.mockResolvedValue({ ok: true, data: undefined });
    view(data());
    expect(screen.getByRole("button", { name: /Turn on Person 3/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Remove Person 3/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(a.remove).toHaveBeenCalledWith("bistro", { member_id: id(3) }));
  });

  it("renames inline", async () => {
    a.name.mockResolvedValue({ ok: true, data: {} });
    view(data());
    fireEvent.click(screen.getByRole("button", { name: /Rename Person 2/ }));
    fireEvent.change(screen.getByLabelText(/^Name of Person 2/), { target: { value: " Maria " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(a.name).toHaveBeenCalledWith("bistro", { member_id: id(2), name: "Maria" }),
    );
    expect((await screen.findByRole("status")).textContent).toContain("Saved: Maria.");
  });
});

describe("counts, filter and rename", () => {
  it("shows accounts and active counts and filters by role", () => {
    view(data());
    expect(screen.getByText("3 accounts · 2 active")).toBeTruthy();
    const all = screen.getByRole("button", { name: "All (3)" });
    expect(all.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Waiter (1)" }));
    expect(screen.getByRole("button", { name: "Waiter (1)" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.queryByText("Person 2")).toBeNull();
    expect(screen.getByText("Person 3")).toBeTruthy();
  });

  it("keeps the rename form open, with the typed name, when the server refuses", async () => {
    a.name.mockResolvedValue({ ok: false, error: "role_rule" });
    view(data());
    fireEvent.click(screen.getByRole("button", { name: /Rename Person 2/ }));
    fireEvent.change(screen.getByLabelText(/^Name of Person 2/), { target: { value: "Maria" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("alert");
    expect((screen.getByLabelText(/^Name of Person 2/) as HTMLInputElement).value).toBe("Maria");
  });

  it("clears the email when the invitation was saved but the email failed", async () => {
    a.invite.mockResolvedValue({ ok: false, error: "email_failed", invite_id: id(7) });
    view(data());
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "n@x.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
    await screen.findByRole("alert");
    expect((screen.getByLabelText(/Email/) as HTMLInputElement).value).toBe("");
  });

  it("shows no role picker when the plan offers the manager no role", () => {
    view(
      data({
        viewerRole: "manager",
        members: [member(3, "waiter")],
        summary: { invitable_roles: ["manager"] },
      }),
    );
    expect(screen.queryByLabelText("Role of Person 3")).toBeNull();
    expect(screen.getByRole("button", { name: "Rename Person 3" })).toBeTruthy();
  });
});

describe("errors", () => {
  it.each(STAFF_ACTION_ERRORS)("shows the message of %s", async (error) => {
    a.role.mockResolvedValue({ ok: false, error });
    view(data());
    fireEvent.change(screen.getByLabelText("Role of Person 2"), { target: { value: "host" } });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(staffErrorText(error, 5));
    expect(alert.textContent).toContain("Error:");
  });

  it("names the plan's staff limit for max_staff", () => {
    expect(staffErrorText("max_staff", 5)).toBe("Your plan allows 5 staff accounts.");
  });

  it("tells the restaurant limit from the invite limit", () => {
    expect(staffErrorText("invite_rate_limited_tenant", null)).toContain("restaurant");
    expect(staffErrorText("invite_rate_limited", null)).not.toContain("restaurant");
  });

  it("refreshes the page when the token ended", async () => {
    a.role.mockResolvedValue({ ok: false, error: "reauth_required" });
    view(data());
    fireEvent.change(screen.getByLabelText("Role of Person 2"), { target: { value: "host" } });
    await screen.findByRole("alert");
    expect(refresh).toHaveBeenCalled();
  });

  it("does not refresh on a plain refusal", async () => {
    a.role.mockResolvedValue({ ok: false, error: "role_rule" });
    view(data());
    fireEvent.change(screen.getByLabelText("Role of Person 2"), { target: { value: "host" } });
    await screen.findByRole("alert");
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("invite form and seats", () => {
  it("shows the seats line with open invites counted", () => {
    view(data({ summary: { active_members: 3, open_invites: 1, max_staff: 5 } }));
    expect(screen.getByText("4 of 5 staff accounts")).toBeTruthy();
  });

  it("offers a manager host and waiter, and sends the invitation", async () => {
    a.invite.mockResolvedValue({ ok: true, data: {} });
    view(data({ viewerRole: "manager" }));
    expect(options(screen.getByLabelText("Role"))).toEqual(["Host", "Waiter"]);
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "New@X.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
    await waitFor(() =>
      expect(a.invite).toHaveBeenCalledWith("bistro", { email: "New@X.test", role: "host" }),
    );
    expect((await screen.findByRole("status")).textContent).toContain(
      "Invitation sent to new@x.test.",
    );
  });

  it("disables inviting when every seat is taken", () => {
    view(data({ summary: { active_members: 4, open_invites: 1, max_staff: 5 } }));
    expect(
      (screen.getByRole("button", { name: "Send invitation" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(STAFF_COPY.seats.full)).toBeTruthy();
  });

  it("warns when over the limit after a downgrade", () => {
    view(data({ summary: { active_members: 5, open_invites: 1, max_staff: 5 } }));
    expect(screen.getByText(STAFF_COPY.seats.over)).toBeTruthy();
  });

  it("says so when the viewer may invite nobody", () => {
    view(data({ summary: { invitable_roles: [] } }));
    expect(screen.getByText(STAFF_COPY.invite.noRoles)).toBeTruthy();
  });
});

describe("demo tenant", () => {
  it("is read-only: a note, the lists, and no form or controls", () => {
    view(
      data({
        tenant: { id: id(9), slug: "bistro", name: "Bistro", is_demo: true },
        summary: { is_demo: true, invitable_roles: [] },
        invites: [
          {
            invite_id: id(7),
            email: "w@x.test",
            role: "waiter",
            state: "open_sent",
            created_at: NOW,
            sent_at: NOW,
            expires_at: "2027-01-17T12:00:00Z",
          },
        ],
      }),
    );
    expect(screen.getByText(STAFF_COPY.demoNote)).toBeTruthy();
    expect(screen.getByText("Person 2")).toBeTruthy();
    expect(screen.getByText("w@x.test")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Send invitation|Remove|Turn|Rename|Resend|Revoke/ }),
    ).toBeNull();
    expect(screen.queryByLabelText("Role of Person 2")).toBeNull();
  });
});

describe("open invitations", () => {
  const invite = (n: number, state: string, role = "waiter") => ({
    invite_id: id(n),
    email: `i${n}@x.test`,
    role,
    state,
    created_at: NOW,
    sent_at: state === "open_unsent" ? null : NOW,
    expires_at: state === "open_unsent" ? null : "2027-01-17T12:00:00Z",
  });

  it("shows each state as words", () => {
    view(
      data({
        invites: [
          invite(1, "open_unsent"),
          invite(2, "open_sent"),
          invite(3, "expired"),
        ] as StaffPageData["invites"],
      }),
    );
    expect(screen.getByText("Not sent")).toBeTruthy();
    expect(screen.getByText("Sent, valid until 17 Jan")).toBeTruthy();
    expect(screen.getByText("Expired")).toBeTruthy();
  });

  it("resends, and revokes after confirming", async () => {
    a.resend.mockResolvedValue({ ok: true, data: {} });
    a.revoke.mockResolvedValue({ ok: true, data: undefined });
    view(data({ invites: [invite(2, "open_sent")] as StaffPageData["invites"] }));
    fireEvent.click(screen.getByRole("button", { name: /Resend i2@x.test/ }));
    await waitFor(() => expect(a.resend).toHaveBeenCalledWith("bistro", { invite_id: id(2) }));
    await screen.findByText(/Invitation sent again to i2@x.test/);
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: /Revoke i2@x.test/ }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: /Revoke i2@x.test/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(a.revoke).toHaveBeenCalledWith("bistro", { invite_id: id(2) }));
  });

  it("shows a platform owner invite as pending, with no Resend or Revoke", () => {
    view(data({ invites: [invite(4, "open_sent", "owner")] as StaffPageData["invites"] }));
    expect(screen.getByText(STAFF_COPY.invites.platformOwner)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Resend|Revoke/ })).toBeNull();
  });

  it("says when there are none", () => {
    view(data());
    expect(screen.getByText(STAFF_COPY.invites.empty)).toBeTruthy();
  });
});
