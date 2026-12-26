import { describe, expect, it } from "vitest";
import {
  requestAssignInputSchema,
  requestDoneInputSchema,
  requestServeReadyInputSchema,
  requestTakeInputSchema,
  requestsInboxSchema,
} from "./requests-inbox";

const ID = "11111111-1111-4111-8111-111111111111";
const AT = "2026-12-26T10:00:00.123456+00:00";

describe("requestsInboxSchema", () => {
  it("parses the document of requests_inbox, with extras null on a call", () => {
    const parsed = requestsInboxSchema.parse({
      now: AT,
      requests: [
        {
          id: ID,
          table_id: ID,
          table_label: "T8",
          kind: "call",
          extras: null,
          payment: null,
          separate: null,
          status: "open",
          created_at: AT,
          taken_at: null,
          expires_at: AT,
          taken_by: null,
          taken_by_name: null,
          assigned_to: null,
          order_id: null,
          order_number: null,
          order_total_minor: null,
          currency: null,
          opened_by: null,
          version: 1,
        },
      ],
      ready_orders: [],
      resolved_today: { requests: 0, orders: 0 },
      recent: [],
      colleagues: [{ user_id: ID, display_name: "Wanda", role: "waiter" }],
    });
    expect(parsed.requests[0]?.extras).toEqual([]);
  });

  it("refuses an expired status the inbox never lists", () => {
    const bad = requestsInboxSchema.safeParse({
      now: AT,
      requests: [{ id: ID, status: "done" }],
      ready_orders: [],
      resolved_today: { requests: 0, orders: 0 },
      recent: [],
      colleagues: [],
    });
    expect(bad.success).toBe(false);
  });
});

describe("action inputs", () => {
  it("drops a client-sent tenant_id", () => {
    expect(requestTakeInputSchema.parse({ id: ID, tenant_id: "x" })).toEqual({ id: ID });
  });
  it("needs a version for assign and done", () => {
    expect(requestAssignInputSchema.safeParse({ id: ID, assignee: ID }).success).toBe(false);
    expect(requestDoneInputSchema.safeParse({ id: ID, version: -1 }).success).toBe(false);
    expect(requestDoneInputSchema.safeParse({ id: ID, version: 3 }).success).toBe(true);
  });
  it("serves by order id", () => {
    expect(requestServeReadyInputSchema.safeParse({ order_id: "nope" }).success).toBe(false);
  });
});
