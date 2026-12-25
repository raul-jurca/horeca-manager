import { describe, expect, it } from "vitest";
import {
  accountsLine,
  filterByRole,
  lastActiveText,
  roleCounts,
  rolesViewerMayGive,
  seatsFull,
  seatsLine,
  seatsOver,
  viewerMayManageMember,
} from "./staff-rules";

describe("rolesViewerMayGive", () => {
  const all = ["manager", "host", "waiter"] as const;
  it("gives an owner every invitable role", () => {
    expect(rolesViewerMayGive("owner", all)).toEqual(["manager", "host", "waiter"]);
  });
  it("gives a manager host and waiter only", () => {
    expect(rolesViewerMayGive("manager", all)).toEqual(["host", "waiter"]);
  });
  it("follows the plan: on the Menu plan only manager is offered", () => {
    expect(rolesViewerMayGive("owner", ["manager"])).toEqual(["manager"]);
    expect(rolesViewerMayGive("manager", ["manager"])).toEqual([]);
  });
  it("gives nothing to other roles or on the demo tenant", () => {
    expect(rolesViewerMayGive("waiter", all)).toEqual([]);
    expect(rolesViewerMayGive("owner", [])).toEqual([]);
  });
});

describe("viewerMayManageMember", () => {
  const m = (role: "owner" | "manager" | "host" | "waiter", is_self = false) => ({ role, is_self });
  it("never lets anyone manage themselves or an owner", () => {
    expect(viewerMayManageMember("owner", m("manager", true))).toBe(false);
    expect(viewerMayManageMember("owner", m("owner"))).toBe(false);
  });
  it("lets an owner manage managers, hosts and waiters", () => {
    for (const r of ["manager", "host", "waiter"] as const) {
      expect(viewerMayManageMember("owner", m(r))).toBe(true);
    }
  });
  it("lets a manager manage hosts and waiters, not managers", () => {
    expect(viewerMayManageMember("manager", m("host"))).toBe(true);
    expect(viewerMayManageMember("manager", m("waiter"))).toBe(true);
    expect(viewerMayManageMember("manager", m("manager"))).toBe(false);
  });
});

describe("seats", () => {
  it("counts active members and open invites", () => {
    const s = { max_staff: 5, active_members: 3, open_invites: 1 };
    expect(seatsLine(s)).toBe("4 of 5 staff accounts");
    expect(seatsFull(s)).toBe(false);
    expect(seatsFull({ ...s, open_invites: 2 })).toBe(true);
    expect(seatsOver({ ...s, open_invites: 3 })).toBe(true);
  });
  it("has no limit when max_staff is null", () => {
    const s = { max_staff: null, active_members: 1, open_invites: 0 };
    expect(seatsLine(s)).toBe("1 staff account");
    expect(seatsFull(s)).toBe(false);
  });
});

describe("lastActiveText", () => {
  const now = "2027-01-10T12:00:00Z";
  it.each([
    [null, "Never"],
    ["2027-01-10T11:59:30Z", "Just now"],
    ["2027-01-10T11:35:00Z", "25 min ago"],
    ["2027-01-10T08:00:00Z", "4 h ago"],
    ["2027-01-09T09:00:00Z", "Yesterday"],
    ["2027-01-05T12:00:00Z", "5 days ago"],
  ])("%s -> %s", (iso, text) => expect(lastActiveText(iso, now)).toBe(text));
});

describe("counts and filters", () => {
  const ms = [
    { role: "owner", active: true },
    { role: "waiter", active: true },
    { role: "waiter", active: false },
  ] as const;
  it("counts accounts and active ones", () => {
    expect(accountsLine(ms)).toBe("3 accounts · 2 active");
    expect(accountsLine([{ active: true }])).toBe("1 account · 1 active");
  });
  it("counts roles that exist, in order", () => {
    expect(roleCounts(ms, ["owner", "manager", "host", "waiter"])).toEqual([
      { role: "owner", count: 1 },
      { role: "waiter", count: 2 },
    ]);
  });
  it("filters by role, or not at all", () => {
    expect(filterByRole(ms, "waiter")).toHaveLength(2);
    expect(filterByRole(ms, null)).toHaveLength(3);
  });
});
