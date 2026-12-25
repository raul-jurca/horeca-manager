import { describe, expect, it } from "vitest";
import { actorLabel, actorText, roleText } from "./labels";
import { makeActivityRow } from "./fixtures";

describe("actorLabel", () => {
  it("shows a named active member with the role", () => {
    expect(actorLabel(makeActivityRow())).toEqual({
      name: "Ana Pop",
      suffix: null,
      role: "waiter",
    });
  });
  it("adds (former staff) to a named member who is no longer active", () => {
    const l = actorLabel(makeActivityRow({ actor_active: false }));
    expect(l).toMatchObject({ name: "Ana Pop", suffix: "(former staff)" });
    expect(actorText(makeActivityRow({ actor_active: false }))).toBe("Ana Pop (former staff)");
  });
  it("says Former staff when there is no name", () => {
    expect(actorLabel(makeActivityRow({ actor_name: null, actor_active: false }))).toEqual({
      name: "Former staff",
      suffix: null,
      role: null,
    });
    expect(actorLabel(makeActivityRow({ actor_name: "  ", actor_active: null })).name).toBe(
      "Former staff",
    );
  });
  it("labels admin, system and guest rows", () => {
    const base = { actor_name: null, actor_role: null, actor_active: null, actor_user_id: null };
    expect(actorLabel(makeActivityRow({ ...base, actor_kind: "admin" })).name).toBe(
      "Platform admin",
    );
    expect(actorLabel(makeActivityRow({ ...base, actor_kind: "system" })).name).toBe("System");
    expect(actorLabel(makeActivityRow({ ...base, actor_kind: "guest" })).name).toBe("Guest");
  });
  it("keeps the role at the time, whatever it is now", () => {
    expect(actorLabel(makeActivityRow({ actor_role: "manager", actor_active: true })).role).toBe(
      "manager",
    );
  });
});

describe("roleText", () => {
  it("raises the first letter", () => {
    expect(roleText("owner")).toBe("Owner");
    expect(roleText(null)).toBeNull();
  });
});
