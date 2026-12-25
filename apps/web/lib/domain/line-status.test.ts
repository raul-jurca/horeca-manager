import { LINE_STATUSES, TENANT_ROLES, type LineStatus, type TenantRole } from "@repo/shared";
import { describe, expect, it } from "vitest";
import { allowedActions, canTransition, type LineAction } from "./line-status";

// Expected rules, written out from the SQL (not derived from the implementation):
// pos_set_line_status: owner/manager/waiter; sent->preparing, sent|preparing->ready,
//   sent|preparing|ready->served. Kitchen: preparing and ready only (the station transitions).
// pos_void_line: owner/manager; sent|preparing|ready->voided.
const STATUS_RULES: [LineStatus, LineStatus][] = [
  ["sent", "preparing"],
  ["sent", "ready"],
  ["preparing", "ready"],
  ["sent", "served"],
  ["preparing", "served"],
  ["ready", "served"],
];
const VOID_FROM: LineStatus[] = ["sent", "preparing", "ready"];
const has = (list: readonly [LineStatus, LineStatus][], f: LineStatus, t: LineStatus) =>
  list.some(([a, b]) => a === f && b === t);

function expected(from: LineStatus, to: LineStatus, role: TenantRole): boolean {
  if (to === "voided") return (role === "owner" || role === "manager") && VOID_FROM.includes(from);
  if (role === "kitchen")
    return (to === "preparing" || to === "ready") && has(STATUS_RULES, from, to);
  return role !== "host" && has(STATUS_RULES, from, to);
}

describe("canTransition (every pair, every role)", () => {
  const cases = TENANT_ROLES.flatMap((role) =>
    LINE_STATUSES.flatMap((from) =>
      LINE_STATUSES.map((to) => [role, from, to, expected(from, to, role)] as const),
    ),
  );
  it.each(cases)("%s: %s -> %s is %s", (role, from, to, allowed) => {
    expect(canTransition(from, to, role)).toBe(allowed);
  });

  it("covers the spec examples", () => {
    expect(canTransition("sent", "ready", "waiter")).toBe(true);
    expect(canTransition("ready", "preparing", "owner")).toBe(false);
    expect(canTransition("served", "voided", "owner")).toBe(false);
    expect(canTransition("sent", "voided", "waiter")).toBe(false);
    expect(canTransition("sent", "served", "host")).toBe(false);
  });
});

describe("allowedActions", () => {
  const table: [LineStatus, TenantRole, LineAction[]][] = [
    ["draft", "owner", ["edit", "remove"]],
    ["draft", "manager", ["edit", "remove"]],
    ["draft", "waiter", ["edit", "remove"]],
    ["draft", "host", []],
    ["sent", "owner", ["preparing", "ready", "served", "void"]],
    ["sent", "manager", ["preparing", "ready", "served", "void"]],
    ["sent", "waiter", ["preparing", "ready", "served"]],
    ["sent", "host", []],
    ["preparing", "owner", ["ready", "served", "void"]],
    ["preparing", "waiter", ["ready", "served"]],
    ["preparing", "host", []],
    ["ready", "manager", ["served", "void"]],
    ["ready", "waiter", ["served"]],
    ["ready", "host", []],
    ["served", "owner", []],
    ["served", "waiter", []],
    ["voided", "owner", []],
    ["voided", "manager", []],
  ];
  it.each(table)("%s as %s", (status, role, actions) => {
    expect(allowedActions({ status }, role)).toEqual(actions);
  });

  it("is consistent with canTransition for every status and role", () => {
    for (const role of TENANT_ROLES) {
      for (const status of LINE_STATUSES) {
        const actions = allowedActions({ status }, role);
        expect(actions.includes("preparing")).toBe(canTransition(status, "preparing", role));
        expect(actions.includes("ready")).toBe(canTransition(status, "ready", role));
        expect(actions.includes("served")).toBe(canTransition(status, "served", role));
        expect(actions.includes("void")).toBe(canTransition(status, "voided", role));
        expect(actions.includes("edit")).toBe(
          status === "draft" && role !== "host" && role !== "kitchen",
        );
        expect(actions.includes("remove")).toBe(
          status === "draft" && role !== "host" && role !== "kitchen",
        );
      }
    }
  });
});
