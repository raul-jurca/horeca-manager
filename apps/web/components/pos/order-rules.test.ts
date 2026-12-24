import { describe, expect, it } from "vitest";
import { orderControls, roleMayWrite } from "./order-rules";

const open = { status: "open" as const, bill_requested_at: null };
const draft = { status: "draft" as const };
const sent = { status: "sent" as const };
const voided = { status: "voided" as const };

describe("roleMayWrite", () => {
  it("is true for owner, manager and waiter, false for host", () => {
    expect(["owner", "manager", "waiter", "host"].map((r) => roleMayWrite(r as never))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });
});

describe("orderControls: Send", () => {
  it("is enabled only with draft lines", () => {
    expect(orderControls("waiter", open, [draft]).canSend).toBe(true);
    expect(orderControls("waiter", open, []).canSend).toBe(false);
    expect(orderControls("waiter", open, [sent, voided]).canSend).toBe(false);
  });

  it("is disabled for a host and for a closed order", () => {
    expect(orderControls("host", open, [draft]).canSend).toBe(false);
    expect(orderControls("waiter", { ...open, status: "closed" }, [draft]).canSend).toBe(false);
  });

  it("counts the drafts", () => {
    expect(orderControls("waiter", open, [draft, draft, sent]).draftCount).toBe(2);
  });
});

describe("orderControls: Cancel", () => {
  it("is allowed with no lines or only drafts", () => {
    expect(orderControls("waiter", open, []).canCancel).toBe(true);
    expect(orderControls("waiter", open, [draft, draft]).canCancel).toBe(true);
  });

  it("is not offered once a line was sent (a voided line was sent too)", () => {
    expect(orderControls("waiter", open, [draft, sent]).canCancel).toBe(false);
    expect(orderControls("manager", open, [voided]).canCancel).toBe(false);
  });

  it("is not offered to a host", () => {
    expect(orderControls("host", open, []).canCancel).toBe(false);
  });
});

describe("orderControls: bill and read-only", () => {
  it("reads the bill flag", () => {
    const c = orderControls("waiter", { ...open, bill_requested_at: "2026-12-24T11:00:00Z" }, []);
    expect(c.billRequested).toBe(true);
    expect(c.canToggleBill).toBe(true);
  });

  it("marks a host as read-only because of the role", () => {
    const c = orderControls("host", open, [sent]);
    expect(c).toMatchObject({ roleReadOnly: true, canWrite: false, canToggleBill: false });
  });
});
