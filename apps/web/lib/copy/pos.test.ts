import { describe, expect, it } from "vitest";
import {
  BILL_COPY,
  ORDERS_COPY,
  billErrorText,
  closeReasonsText,
  formatStaffDateTime,
  stationSummaryText,
  ticketByline,
} from "./pos";

describe("station copy", () => {
  it("renders the summary line", () => {
    expect(stationSummaryText({ ticketCount: 6, oldestWaitingMinutes: 14 })).toBe(
      "6 tickets · oldest waiting 14 min",
    );
    expect(stationSummaryText({ ticketCount: 4, oldestWaitingMinutes: null })).toBe(
      "4 tickets · nothing waiting",
    );
    expect(stationSummaryText({ ticketCount: 1, oldestWaitingMinutes: 0 })).toBe(
      "1 ticket · oldest waiting 0 min",
    );
  });

  it("renders the ticket byline", () => {
    expect(ticketByline(58, "Andrei P.")).toBe("#58 · Andrei P.");
    expect(ticketByline(7, "—")).toBe("#7 · —");
  });

  it("formats dates en-GB, 24 hour, in the tenant's zone", () => {
    expect(formatStaffDateTime("2026-12-24T12:05:00Z", "Europe/Bucharest")).toBe(
      "24/12/2026, 14:05",
    );
    expect(formatStaffDateTime("2026-12-24T22:05:00Z", "Europe/Bucharest")).toBe(
      "25/12/2026, 00:05",
    );
  });
});

describe("orders copy", () => {
  it("writes the item summary", () => {
    expect(ORDERS_COPY.summary({ first: [], more: 0 })).toBe("No items");
    expect(ORDERS_COPY.summary({ first: [{ quantity: 2, name: "Soup" }], more: 0 })).toBe(
      "2 × Soup",
    );
    expect(
      ORDERS_COPY.summary({
        first: [
          { quantity: 2, name: "Soup" },
          { quantity: 1, name: "Beer" },
        ],
        more: 3,
      }),
    ).toBe("2 × Soup, 1 × Beer and 3 more");
  });

  it("writes the header", () => {
    expect(ORDERS_COPY.header(1, "42,00 lei")).toBe("1 open order · 42,00 lei");
    expect(ORDERS_COPY.header(0, "0,00 lei")).toBe("0 open orders · 0,00 lei");
  });
});

describe("bill copy", () => {
  const money = (n: number) => `${n / 100} lei`;

  it("lists the close reasons as text", () => {
    expect(closeReasonsText(["drafts", "balance"])).toEqual([
      BILL_COPY.closeReasons.drafts,
      BILL_COPY.closeReasons.balance,
    ]);
  });

  it("names the amounts the database sent", () => {
    expect(billErrorText({ code: "overpayment", message: "m", amountMinor: 250 }, money)).toContain(
      "2.5 lei",
    );
    expect(
      billErrorText({ code: "invalid_amount", message: "m", amountMinor: 18600 }, money),
    ).toContain("186 lei");
    expect(
      billErrorText({ code: "invalid_amount", message: "m", detail: "zero_amount" }, money),
    ).toContain("nothing");
    expect(billErrorText({ code: "invalid_split", message: "m", amountMinor: 5 }, money)).toContain(
      "0.05 lei",
    );
    expect(billErrorText({ code: "invalid_split", message: "m", amountMinor: 0 }, money)).toBe(
      "There is nothing left to split.",
    );
    expect(
      billErrorText({ code: "part_amount_changed", message: "m", amountMinor: 3333 }, money),
    ).toContain("33.33 lei");
    expect(
      billErrorText({ code: "void_payment_first", message: "m", detail: "paid_units" }, money),
    ).toContain("paid");
  });

  it("falls back to the message", () => {
    expect(billErrorText({ code: "overpayment", message: "plain" }, money)).toBe("plain");
    expect(billErrorText({ code: "stale_version", message: "stale" }, money)).toBe("stale");
    expect(billErrorText({ code: "void_payment_first", message: "first" }, money)).toBe("first");
  });
});
