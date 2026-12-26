import { ACTIVITY_ACTIONS } from "@repo/shared";
import { describe, expect, it } from "vitest";
import { describeActivity } from "./describe";
import { RON, makeActivityRow } from "./fixtures";

const ctx = { format: RON, timezone: "Europe/Bucharest" };
const plain = (s: string) => s.replaceAll("\u00a0", " ");
const say = (action: string, summary: Record<string, unknown> = {}, over = {}) => {
  const d = describeActivity(makeActivityRow({ action, summary, ...over }), ctx);
  return { ...d, text: plain(d.text), detail: d.detail === null ? null : plain(d.detail) };
};

describe("describeActivity: orders", () => {
  it("opens an order with its guests", () => {
    expect(say("order_opened", { table: "T4", guests: 2 })).toMatchObject({
      text: "Opened the order",
      detail: "2 guests",
    });
    expect(say("order_opened", { guests: 1 }).detail).toBe("1 guest");
  });
  it("changes guests, the bill request and the split", () => {
    expect(say("guests_changed", { guests: { from: 2, to: 4 } })).toMatchObject({
      text: "Changed the number of guests",
      detail: "2 → 4",
    });
    expect(say("bill_requested").text).toBe("Requested the bill");
    expect(say("bill_request_cleared").text).toBe("Cleared the bill request");
    expect(say("split_set", { parts: 3, base_minor: 9000, currency: "RON" })).toMatchObject({
      text: "Split the bill into 3 equal parts",
      detail: "Base 90,00 lei",
    });
    expect(say("split_cleared", { parts: 3 })).toMatchObject({
      text: "Cleared the bill split",
      detail: "Was 3 parts",
    });
  });
  it("closes with total, paid and tips, in the order's currency", () => {
    const closed = say("order_closed", {
      total_minor: 7000,
      paid_minor: 7000,
      tips_minor: 900,
      currency: "RON",
    });
    expect(closed).toMatchObject({
      text: "Closed the order",
      detail: "Total 70,00 lei, paid 70,00 lei, tips 9,00 lei",
    });
    expect(
      say("order_closed", { total_minor: 1000, paid_minor: 1000, tips_minor: 0, currency: "EUR" })
        .detail,
    ).toBe("Total 10,00 EUR, paid 10,00 EUR");
  });
  it("flags a cancel", () => {
    expect(say("order_cancelled")).toMatchObject({ text: "Cancelled the order", attention: true });
    expect(say("order_moved").text).toBe("Moved the order to another table");
  });
});

describe("describeActivity: lines and kitchen", () => {
  it("adds, changes, removes and sends lines", () => {
    expect(
      say("lines_added", {
        count: 3,
        items: [
          { name: "Soup", quantity: 2 },
          { name: "Cake", quantity: 1 },
        ],
      }).text,
    ).toBe("Added 2 × Soup, 1 × Cake");
    expect(say("lines_added", { count: 2 }).text).toBe("Added 2 lines");
    expect(
      say("line_changed", { name: "Soup", quantity: { from: 1, to: 2 }, note_changed: true }),
    ).toMatchObject({
      text: "Changed Soup",
      detail: "quantity 1 → 2, note edited",
    });
    expect(
      say("line_removed", { count: 1, items: [{ name: "Cake", quantity: 1, status: "draft" }] })
        .text,
    ).toBe("Removed 1 × Cake");
    expect(say("lines_sent", { station: "bar", batch: 1, count: 3 }).text).toBe(
      "Sent 3 lines to the bar",
    );
    expect(say("lines_sent", { station: "kitchen", count: 1 }).text).toBe(
      "Sent 1 line to the kitchen",
    );
  });
  it("names the kitchen steps", () => {
    expect(
      say("lines_status", { station: "kitchen", from: "sent", to: "preparing", count: 2 }).text,
    ).toBe("Started preparing 2 lines");
    expect(
      say("lines_status", { station: "kitchen", from: "preparing", to: "ready", count: 1 }).text,
    ).toBe("Marked 1 line ready");
    expect(
      say("lines_status", { station: "bar", from: "ready", to: "served", count: 4 }).text,
    ).toBe("Marked 4 lines served");
    expect(say("ticket_bumped", { station: "kitchen", count: 2 })).toMatchObject({
      text: "Bumped a ticket of the kitchen",
      detail: "2 lines",
    });
    expect(say("ticket_recalled", { station: "bar", count: 1 }).text).toBe(
      "Recalled a ticket of the bar",
    );
  });
  it("voids a line with its reason, flagged", () => {
    expect(
      say("line_voided", {
        name: "Cake",
        quantity: 1,
        amount_minor: 1800,
        currency: "RON",
        reason: "Too sweet",
      }),
    ).toMatchObject({ text: "Voided line Cake (Too sweet)", detail: "18,00 lei", attention: true });
    expect(
      say("line_voided", { name: "Soup", quantity: 2, amount_minor: 5600, currency: "RON" }).text,
    ).toBe("Voided line 2 × Soup");
  });
});

describe("describeActivity: payments", () => {
  it("shows the amount and the tip", () => {
    expect(
      say("payment_recorded", {
        amount_minor: 7000,
        tip_minor: 900,
        currency: "RON",
        method: "card",
        kind: "amount",
      }),
    ).toMatchObject({ text: "Payment 70,00 lei + tip 9,00 lei", detail: "By card" });
    expect(
      say("payment_recorded", {
        amount_minor: 7000,
        tip_minor: 0,
        currency: "RON",
        method: "cash",
        split_part: 2,
        items: 3,
      }),
    ).toMatchObject({
      text: "Payment 70,00 lei",
      detail: "By cash, part 2, 3 items",
    });
  });
  it("voids a payment with its reason, flagged", () => {
    expect(
      say("payment_voided", {
        amount_minor: 7000,
        tip_minor: 0,
        currency: "RON",
        reason: "Wrong card",
      }),
    ).toMatchObject({
      text: "Voided payment 70,00 lei (Wrong card)",
      attention: true,
    });
  });
});

describe("describeActivity: tables, areas and map", () => {
  it("names the table from the row's label", () => {
    const at = { table_label: "T4" };
    expect(say("table_created", { label: "T4", seats: 4, area: "Terrace" }, at)).toMatchObject({
      text: "Created table T4",
      detail: "4 seats in Terrace",
    });
    expect(
      say("table_renamed", { label: { from: "T4", to: "T5" } }, { table_label: "T5" }).text,
    ).toBe("Renamed table T4 to T5");
    expect(say("table_moved", { x: { from: 1, to: 3 } }, at).text).toBe("Moved table T4");
    expect(say("table_moved", { area: { from: "Hall", to: "Terrace" } }, at).detail).toBe(
      "Area Hall → Terrace",
    );
    expect(say("table_resized", { shape: { from: "round", to: "square" } }, at)).toMatchObject({
      text: "Resized table T4",
      detail: "Shape round → square",
    });
    expect(say("seats_changed", { seats: { from: 4, to: 6 } }, at)).toMatchObject({
      text: "Changed the seats of table T4",
      detail: "4 → 6",
    });
    expect(say("table_archived", {}, at).text).toBe("Archived table T4");
    expect(say("table_code_replaced", { label: "T4" }, at).text).toBe(
      "Replaced the QR code of table T4",
    );
    expect(say("table_deleted", {}, at)).toMatchObject({
      text: "Deleted table T4",
      attention: true,
    });
  });
  it("names areas and map elements", () => {
    expect(say("area_created", { name: "Terrace" }).text).toBe("Created area Terrace");
    expect(say("area_renamed", { name: { from: "Hall", to: "Salon" } }).text).toBe(
      "Renamed area Hall to Salon",
    );
    expect(say("area_resized", { name: "Terrace", grid_width: { from: 10, to: 12 } }).text).toBe(
      "Resized area Terrace",
    );
    expect(say("area_deleted", { name: "Terrace" }).text).toBe("Deleted area Terrace");
    expect(say("element_added", { kind: "bar", area: "Hall" })).toMatchObject({
      text: "Added bar",
      detail: "In Hall",
    });
    expect(say("element_moved", { kind: "wall" }).text).toBe("Changed wall");
    expect(say("element_removed", { kind: "entrance" }).text).toBe("Removed entrance");
  });
  it("never throws on an odd summary and falls back to the action name", () => {
    expect(say("table_created", { seats: "many" }).text).toBe("Created table T4");
    expect(say("lines_added", { items: "x" }).text).toBe("Added 1 line");
    expect(say("something_new").text).toBe("Something new");
  });
  it("covers every action the log can write", () => {
    for (const action of ACTIVITY_ACTIONS) {
      const d = say(action);
      expect(d.text, action).not.toBe("");
      expect(d.text, action).not.toMatch(/_/);
    }
  });
});

describe("describeActivity: bookings and queue", () => {
  const book = (action: string, summary: Record<string, unknown> = {}) =>
    describeActivity(
      makeActivityRow({ source: "reservation", entity: "reservation", action, summary }),
      ctx,
    );
  const queue = (action: string, summary: Record<string, unknown> = {}) =>
    describeActivity(
      makeActivityRow({ source: "queue", entity: "queue_entry", action, summary }),
      ctx,
    );

  it("tells the booking story with the party", () => {
    expect(book("created", { party: 4 }).text).toBe("Booking created — party 4");
    expect(book("confirmed").text).toBe("Booking confirmed");
    expect(book("arrived", { party: 4 }).text).toBe("Booking arrived — party 4");
    expect(book("declined", { reason: "Full" })).toMatchObject({
      text: "Booking declined (Full)",
      attention: true,
    });
    expect(book("cancelled").text).toBe("Booking cancelled");
    expect(book("erased")).toMatchObject({ text: "Guest details erased", attention: false });
    expect(book("no_show", { party: 2 })).toMatchObject({
      text: "Booking marked no-show — party 2",
      attention: true,
    });
    expect(book("table_assigned").text).toBe("Table assigned to a booking: T4");
  });
  it("shows what a change did, in the restaurant's time zone", () => {
    const d = book("changed", {
      from_party: 2,
      to_party: 4,
      from_starts_at: "2026-12-24T17:00:00.000Z",
      to_starts_at: "2026-12-24T18:30:00.000Z",
    });
    expect(d.text).toBe("Booking changed");
    expect(plain(d.detail ?? "")).toBe("party 2 → 4, time 24 Dec, 19:00 → 24 Dec, 20:30");
  });
  it("tells the queue story", () => {
    expect(queue("joined", { party: 3 }).text).toBe("Joined the queue — party 3");
    expect(queue("called").text).toBe("Called to the door");
    expect(queue("seated", { party: 3 }).text).toBe("Seated from the queue — party 3");
    expect(queue("no_show").attention).toBe(true);
    expect(queue("left").text).toBe("Left the queue");
    expect(queue("removed", { reason: "Gone" }).text).toBe("Removed from the queue (Gone)");
    expect(queue("expired").text).toBe("Queue entry expired");
    expect(queue("moved", { direction: "up" }).text).toBe("Moved up in the queue");
  });
  it("shows only what the allowlist can carry: no guest data in the words", () => {
    const d = book("created", {
      party: 2,
      name: "Maria Ionescu",
      phone: "+40722111222",
      email: "m@example.com",
      note: "allergic",
    });
    expect(JSON.stringify(d)).not.toMatch(/Maria|40722|example|allergic/);
  });
});
