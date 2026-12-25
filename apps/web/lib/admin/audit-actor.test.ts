import { describe, expect, it } from "vitest";
import { auditActorLabel } from "./audit-actor";

describe("auditActorLabel", () => {
  it("labels admin actions as the platform admin", () => {
    for (const action of ["send_invite", "invite_owner", "set_tenant_plan", "create_tenant"]) {
      expect(auditActorLabel({ action, details: { email: "x@y.test" } })).toBe("Platform admin");
    }
  });
  it("labels accept and promotion as the invitee, with the email when the row has it", () => {
    expect(auditActorLabel({ action: "accept_invite", details: { email: "o@r.test" } })).toBe(
      "Invitee o@r.test",
    );
    expect(auditActorLabel({ action: "promote_to_owner", details: { user_id: "u" } })).toBe(
      "Invitee",
    );
  });
});
