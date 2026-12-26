import { describe, expect, it } from "vitest";
import type { InboxReadyOrder, InboxRequest } from "@repo/shared";
import {
  applyFilter,
  buildItems,
  callingTables,
  clockTime,
  firstItemKeyOfTable,
  inboxCounts,
  isMine,
  litTableIds,
  msUntilNextExpiry,
  visibleItems,
} from "./inbox";

const ME = "00000000-0000-4000-8000-00000000000a";
const OTHER = "00000000-0000-4000-8000-00000000000b";
const T = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const at = (min: number) => new Date(Date.UTC(2026, 11, 26, 10, min)).toISOString();
const NOW = Date.parse(at(10));

function req(over: Partial<InboxRequest> & { id: string }): InboxRequest {
  return {
    table_id: T(1),
    table_label: "T1",
    kind: "call",
    extras: [],
    payment: null,
    separate: null,
    status: "open",
    created_at: at(0),
    taken_at: null,
    expires_at: at(30),
    taken_by: null,
    taken_by_name: null,
    assigned_to: null,
    order_id: null,
    order_number: null,
    order_total_minor: null,
    currency: null,
    opened_by: null,
    version: 1,
    ...over,
  };
}

function ready(over: Partial<InboxReadyOrder> & { order_id: string }): InboxReadyOrder {
  return {
    order_number: 48,
    table_id: T(2),
    table_label: "T2",
    ready_since: at(5),
    opened_by: null,
    summary: { lines: [{ name: "Burger", quantity: 2 }], more: 0 },
    ...over,
  };
}

describe("buildItems", () => {
  it("merges requests and ready orders, oldest first", () => {
    const items = buildItems({
      requests: [
        req({ id: "r-late", created_at: at(8) }),
        req({ id: "r-early", created_at: at(1) }),
      ],
      ready_orders: [ready({ order_id: "o-mid", ready_since: at(4) })],
    });
    expect(items.map((i) => i.key)).toEqual(["request:r-early", "ready:o-mid", "request:r-late"]);
  });

  it("orders a request by when it was made, not by when it was reopened or taken", () => {
    const items = buildItems({
      requests: [
        req({ id: "a", created_at: at(2), taken_at: at(9), status: "taken" }),
        req({ id: "b", created_at: at(3) }),
      ],
      ready_orders: [],
    });
    expect(items.map((i) => i.key)).toEqual(["request:a", "request:b"]);
  });

  it("breaks a tie by key so the order is stable", () => {
    const items = buildItems({
      requests: [req({ id: "b" }), req({ id: "a" })],
      ready_orders: [],
    });
    expect(items.map((i) => i.key)).toEqual(["request:a", "request:b"]);
  });
});

describe("expiry on the client", () => {
  const items = buildItems({
    requests: [req({ id: "soon", expires_at: at(12) }), req({ id: "later", expires_at: at(40) })],
    ready_orders: [ready({ order_id: "o1" })],
  });

  it("hides a request once its expires_at has passed, never a ready order", () => {
    expect(visibleItems(items, Date.parse(at(11))).length).toBe(3);
    expect(visibleItems(items, Date.parse(at(12))).map((i) => i.key)).toEqual([
      "request:later",
      "ready:o1",
    ]);
  });

  it("says when the next row expires", () => {
    expect(msUntilNextExpiry(items, NOW)).toBe(2 * 60_000);
    expect(msUntilNextExpiry(items, Date.parse(at(13)))).toBe(27 * 60_000);
    expect(msUntilNextExpiry(items, Date.parse(at(41)))).toBeNull();
  });

  it("never returns 0 or a value setTimeout cannot hold", () => {
    const far = buildItems({
      requests: [req({ id: "x", expires_at: new Date(NOW + 40 * 86_400_000).toISOString() })],
      ready_orders: [],
    });
    expect(msUntilNextExpiry(far, NOW)).toBe(2_147_000_000);
    expect(
      msUntilNextExpiry(
        buildItems({
          requests: [req({ id: "y", expires_at: new Date(NOW + 1).toISOString() })],
          ready_orders: [],
        }),
        NOW,
      ),
    ).toBe(1);
  });
});

describe("Only my tables", () => {
  const items = buildItems({
    requests: [
      req({ id: "mine-assigned", created_at: at(4), assigned_to: ME }),
      req({ id: "mine-taken", created_at: at(1), status: "taken", taken_by: ME, taken_at: at(2) }),
      req({ id: "my-table", created_at: at(2), opened_by: ME }),
      req({ id: "theirs", created_at: at(3), opened_by: OTHER, assigned_to: OTHER }),
    ],
    ready_orders: [
      ready({ order_id: "o-mine", opened_by: ME, ready_since: at(6) }),
      ready({ order_id: "o-theirs", opened_by: OTHER }),
    ],
  });

  it("keeps requests assigned to or taken by me, and items of tables I opened", () => {
    const keys = items.filter((i) => isMine(i, ME)).map((i) => i.key);
    expect(keys.sort()).toEqual(
      ["ready:o-mine", "request:mine-assigned", "request:mine-taken", "request:my-table"].sort(),
    );
  });

  it("puts what was handed to me first, the rest oldest first", () => {
    const shown = applyFilter(items, { onlyMine: true, userId: ME }).map((i) => i.key);
    expect(shown).toEqual([
      "request:mine-assigned",
      "request:mine-taken",
      "request:my-table",
      "ready:o-mine",
    ]);
  });

  it("is the full list when off", () => {
    expect(applyFilter(items, { onlyMine: false, userId: ME })).toHaveLength(6);
  });
});

describe("inboxCounts", () => {
  it("counts open, mine and resolved today (requests plus served orders)", () => {
    const items = buildItems({
      requests: [req({ id: "a", assigned_to: ME }), req({ id: "b" })],
      ready_orders: [ready({ order_id: "o" })],
    });
    expect(inboxCounts(items, { requests: 4, orders: 3 }, ME)).toEqual({
      open: 3,
      mine: 1,
      resolvedToday: 7,
    });
  });
});

describe("the Calling marker", () => {
  const requests = [
    req({ id: "c1", table_id: T(1), kind: "call", expires_at: at(30) }),
    req({ id: "c2", table_id: T(1), kind: "extras", extras: ["water"], expires_at: at(35) }),
    req({ id: "taken", table_id: T(2), kind: "call", status: "taken", taken_at: at(3) }),
    req({ id: "bill", table_id: T(3), kind: "bill" }),
    req({ id: "old", table_id: T(4), kind: "call", expires_at: at(9) }),
  ];

  it("marks tables with an open call or extras request, not taken, bill or expired ones", () => {
    expect(callingTables(requests, NOW).map((c) => c.table_id)).toEqual([T(1)]);
  });

  it("keeps the marker until the later of two requests expires", () => {
    expect(callingTables(requests, NOW)[0]?.expires_at).toBe(at(35));
  });

  it("lights only tables whose marker has not expired", () => {
    const calling = callingTables(requests, NOW);
    expect(litTableIds(calling, Date.parse(at(34))).has(T(1))).toBe(true);
    expect(litTableIds(calling, Date.parse(at(35))).has(T(1))).toBe(false);
  });
});

describe("firstItemKeyOfTable", () => {
  it("finds the first row of a table, requests or ready orders", () => {
    const items = buildItems({
      requests: [req({ id: "a", table_id: T(1), created_at: at(3) })],
      ready_orders: [ready({ order_id: "o", table_id: T(1), ready_since: at(1) })],
    });
    expect(firstItemKeyOfTable(items, T(1))).toBe("ready:o");
    expect(firstItemKeyOfTable(items, T(9))).toBeNull();
  });
});

describe("clockTime", () => {
  it("shows the restaurant's local time", () => {
    expect(clockTime("2026-12-26T17:38:00+00:00", "Europe/Bucharest")).toBe("19:38");
    expect(clockTime("2026-12-26T17:38:00+00:00", "UTC")).toBe("17:38");
  });
  it("is empty for a bad time or zone rather than throwing", () => {
    expect(clockTime("nope", "UTC")).toBe("");
    expect(clockTime("2026-12-26T17:38:00+00:00", "Not/AZone")).toBe("");
  });
});
