import { describe, expect, it } from "vitest";
import {
  billBalance,
  billSummary,
  billTotal,
  canClearSplit,
  canClose,
  canSplit,
  cashChange,
  equalSplitParts,
  itemPaymentAmount,
  linePaidState,
  paidTotal,
  paidUnitsByLine,
  splitShouldClear,
  tipFromPercent,
  tipsTotal,
  unpaidUnits,
  type BillLine,
  type BillPayment,
  type BillPaymentLine,
} from "./bill";

const line = (id: string, price: number, quantity: number, status: BillLine["status"] = "sent") =>
  ({ id, unit_price_minor: price, quantity, status }) satisfies BillLine;

let n = 0;
const pay = (over: Partial<BillPayment> = {}): BillPayment => ({
  id: `p${++n}`,
  kind: "amount",
  method: "cash",
  amount_minor: 100,
  tip_minor: 0,
  split_seq: null,
  split_part: null,
  voided_at: null,
  ...over,
});
const part = (seq: number, part: number, amount: number, over: Partial<BillPayment> = {}) =>
  pay({ kind: "equal_part", split_seq: seq, split_part: part, amount_minor: amount, ...over });
const VOIDED = "2026-12-25T10:00:00Z";

describe("total, paid, balance, tips", () => {
  const lines = [
    line("a", 1200, 2), // 2400
    line("b", 500, 1, "served"), // 500
    line("c", 999, 3, "draft"), // not on the bill
    line("d", 700, 1, "voided"), // not on the bill
    line("e", 300, 1, "preparing"),
    line("f", 100, 1, "ready"),
  ];

  it("totals sent, preparing, ready and served lines only", () => {
    expect(billTotal(lines)).toBe(2400 + 500 + 300 + 100);
    expect(billTotal([])).toBe(0);
    expect(billTotal([line("x", 100, 1, "draft"), line("y", 100, 1, "voided")])).toBe(0);
  });

  it("ignores voided payments", () => {
    const payments = [pay({ amount_minor: 1000 }), pay({ amount_minor: 500, voided_at: VOIDED })];
    expect(paidTotal(payments)).toBe(1000);
    expect(billBalance(lines, payments)).toBe(3300 - 1000);
  });

  it("tips never change the balance and are counted without voided ones", () => {
    const payments = [
      pay({ amount_minor: 3300, tip_minor: 400 }),
      pay({ amount_minor: 50, tip_minor: 999, voided_at: VOIDED }),
    ];
    expect(tipsTotal(payments)).toBe(400);
    expect(billBalance(lines, payments)).toBe(0);
  });

  it("is 0 for an empty bill", () => {
    expect(billBalance([], [])).toBe(0);
    expect(tipsTotal([])).toBe(0);
  });
});

describe("paid units per line", () => {
  const payments = [pay({ id: "pa", kind: "items" }), pay({ id: "pb", kind: "items" })];
  const voided = pay({ id: "pv", kind: "items", voided_at: VOIDED });
  const pls: BillPaymentLine[] = [
    { payment_id: "pa", order_line_id: "beer", quantity: 2 },
    { payment_id: "pb", order_line_id: "beer", quantity: 1 },
    { payment_id: "pb", order_line_id: "soup", quantity: 1 },
    { payment_id: "pv", order_line_id: "soup", quantity: 1 },
  ];

  it("sums payment_lines over payments that are not voided", () => {
    const units = paidUnitsByLine([...payments, voided], pls);
    expect(units.get("beer")).toBe(3);
    expect(units.get("soup")).toBe(1);
    expect(units.has("nothing")).toBe(false);
  });

  it("frees the units of a voided payment", () => {
    const units = paidUnitsByLine([payments[0]!, voided], pls);
    expect(units.get("beer")).toBe(2);
    expect(units.has("soup")).toBe(false);
  });

  it("ignores payment lines of an unknown payment", () => {
    expect(paidUnitsByLine([], pls).size).toBe(0);
  });

  it("names the paid state of a line", () => {
    expect(linePaidState(3, 0)).toBe("unpaid");
    expect(linePaidState(3, 2)).toBe("partly_paid");
    expect(linePaidState(3, 3)).toBe("paid");
    expect(unpaidUnits({ quantity: 3 }, 2)).toBe(1);
    expect(unpaidUnits({ quantity: 3 }, 5)).toBe(0);
  });
});

describe("itemPaymentAmount", () => {
  const lines = [
    line("beer", 1200, 3),
    line("soup", 2800, 1, "served"),
    line("draft", 500, 1, "draft"),
    line("gone", 500, 1, "voided"),
    line("free", 0, 1),
  ];
  const none = new Map<string, number>();

  it("multiplies unit price by units", () => {
    expect(itemPaymentAmount(lines, none, [{ order_line_id: "beer", quantity: 2 }])).toEqual({
      ok: true,
      amountMinor: 2400,
    });
    expect(
      itemPaymentAmount(lines, none, [
        { order_line_id: "beer", quantity: 3 },
        { order_line_id: "soup", quantity: 1 },
      ]),
    ).toEqual({ ok: true, amountMinor: 6400 });
  });

  it("limits a selection to the unpaid units", () => {
    const paid = new Map([["beer", 2]]);
    expect(itemPaymentAmount(lines, paid, [{ order_line_id: "beer", quantity: 1 }])).toEqual({
      ok: true,
      amountMinor: 1200,
    });
    expect(itemPaymentAmount(lines, paid, [{ order_line_id: "beer", quantity: 2 }])).toEqual({
      ok: false,
      reason: "already_paid",
      lineId: "beer",
    });
  });

  it("rejects drafts, voided and unknown lines", () => {
    expect(itemPaymentAmount(lines, none, [{ order_line_id: "draft", quantity: 1 }])).toMatchObject(
      {
        reason: "not_payable",
      },
    );
    expect(itemPaymentAmount(lines, none, [{ order_line_id: "gone", quantity: 1 }])).toMatchObject({
      reason: "not_payable",
    });
    expect(itemPaymentAmount(lines, none, [{ order_line_id: "zzz", quantity: 1 }])).toMatchObject({
      reason: "unknown_line",
    });
  });

  it("rejects an empty, duplicate, zero or fractional selection", () => {
    expect(itemPaymentAmount(lines, none, [])).toEqual({ ok: false, reason: "empty" });
    expect(itemPaymentAmount(lines, none, [{ order_line_id: "beer", quantity: 0 }])).toMatchObject({
      reason: "invalid_quantity",
    });
    expect(
      itemPaymentAmount(lines, none, [{ order_line_id: "beer", quantity: 1.5 }]),
    ).toMatchObject({ reason: "invalid_quantity" });
    expect(
      itemPaymentAmount(lines, none, [
        { order_line_id: "beer", quantity: 1 },
        { order_line_id: "beer", quantity: 1 },
      ]),
    ).toMatchObject({ reason: "duplicate_line" });
  });

  it("rejects an item payment of 0", () => {
    expect(itemPaymentAmount(lines, none, [{ order_line_id: "free", quantity: 1 }])).toEqual({
      ok: false,
      reason: "zero_amount",
    });
  });
});

describe("equalSplitParts", () => {
  const amounts = (parts: ReturnType<typeof equalSplitParts>) => parts.map((p) => p.amountMinor);
  const split = { parts: 3, seq: 1 };

  it("splits evenly", () => {
    expect(amounts(equalSplitParts({ parts: 4, seq: 1 }, 10000, []))).toEqual([
      2500, 2500, 2500, 2500,
    ]);
  });

  it("gives the remainder one unit each to the first parts", () => {
    expect(amounts(equalSplitParts(split, 10000, []))).toEqual([3334, 3333, 3333]);
    expect(amounts(equalSplitParts({ parts: 4, seq: 1 }, 10002, []))).toEqual([
      2501, 2501, 2500, 2500,
    ]);
    expect(amounts(equalSplitParts({ parts: 5, seq: 1 }, 7, []))).toEqual([2, 2, 1, 1, 1]);
  });

  it("always adds up to the balance", () => {
    for (let parts = 2; parts <= 20; parts++) {
      for (const balance of [parts, parts + 1, 9999, 12345, 2147483647]) {
        const total = equalSplitParts({ parts, seq: 1 }, balance, []).reduce(
          (s, p) => s + p.amountMinor,
          0,
        );
        expect(total).toBe(balance);
      }
    }
  });

  it("keeps paid parts as paid and shares the balance among the unpaid ones", () => {
    // 100,00 split in 3: part 1 paid 33,34 -> balance 66,66 shared by parts 2 and 3
    const payments = [part(1, 1, 3334, { method: "card", tip_minor: 300 })];
    const parts = equalSplitParts(split, 6666, payments);
    expect(amounts(parts)).toEqual([3334, 3333, 3333]);
    expect(parts[0]).toMatchObject({ paid: true, method: "card", tipMinor: 300 });
    expect(parts[1]).toMatchObject({ paid: false, paymentId: null });
  });

  it("gives the remainder to the first UNPAID parts, not to part 1", () => {
    // part 1 paid, balance 6667 for parts 2 and 3: 3334 then 3333
    const parts = equalSplitParts(split, 6667, [part(1, 1, 3333)]);
    expect(amounts(parts)).toEqual([3333, 3334, 3333]);
  });

  it("keeps a paid part's amount when the balance changes afterwards", () => {
    // a line was sent after part 2 was paid: the unpaid parts 1 and 3 share the new balance
    const parts = equalSplitParts(split, 5001, [part(1, 2, 3333)]);
    expect(amounts(parts)).toEqual([2501, 3333, 2500]);
  });

  it("reopens a part when its payment is voided", () => {
    const voided = part(1, 1, 3334, { voided_at: VOIDED });
    const parts = equalSplitParts(split, 10000, [voided]);
    expect(parts[0]).toMatchObject({ paid: false, amountMinor: 3334 });
  });

  it("ignores payments of an earlier split and of other kinds", () => {
    const payments = [part(1, 1, 500), pay({ kind: "items", amount_minor: 500 })];
    const parts = equalSplitParts({ parts: 3, seq: 2 }, 9000, payments);
    expect(parts.every((p) => !p.paid)).toBe(true);
    expect(amounts(parts)).toEqual([3000, 3000, 3000]);
  });

  it("shows zero for every part when all are paid", () => {
    const payments = [part(1, 1, 10), part(1, 2, 10), part(1, 3, 10)];
    const parts = equalSplitParts(split, 0, payments);
    expect(parts.every((p) => p.paid)).toBe(true);
    expect(amounts(parts)).toEqual([10, 10, 10]);
  });

  it("does not go negative on an overpaid bill", () => {
    expect(amounts(equalSplitParts({ parts: 2, seq: 1 }, -5, []))).toEqual([0, 0]);
  });
});

describe("split rules", () => {
  it("canSplit needs 2-20 parts and a balance of at least that many units", () => {
    expect(canSplit(1000, 2)).toBe(true);
    expect(canSplit(20, 20)).toBe(true);
    expect(canSplit(19, 20)).toBe(false);
    expect(canSplit(0, 2)).toBe(false);
    expect(canSplit(-10, 2)).toBe(false);
    expect(canSplit(1000, 1)).toBe(false);
    expect(canSplit(1000, 21)).toBe(false);
    expect(canSplit(1000, 2.5)).toBe(false);
  });

  it("clears itself when the balance is smaller than the unpaid parts, or parts are done with a balance", () => {
    const split = { parts: 3, seq: 1 };
    expect(splitShouldClear(split, 2, [])).toBe(true);
    expect(splitShouldClear(split, 3, [])).toBe(false);
    expect(splitShouldClear(split, 0, [])).toBe(true);
    const paid = [part(1, 1, 10), part(1, 2, 10)];
    expect(splitShouldClear(split, 1, paid)).toBe(false);
    expect(splitShouldClear(split, 0, paid)).toBe(true);
    const all = [...paid, part(1, 3, 10)];
    expect(splitShouldClear(split, 0, all)).toBe(false);
    expect(splitShouldClear(split, 5, all)).toBe(true);
  });

  it("can be cleared only while no part of the current split is paid", () => {
    const split = { parts: 3, seq: 2 };
    expect(canClearSplit(split, [])).toBe(true);
    expect(canClearSplit(split, [part(1, 1, 10)])).toBe(true); // an earlier split
    expect(canClearSplit(split, [part(2, 1, 10, { voided_at: VOIDED })])).toBe(true);
    expect(canClearSplit(split, [part(2, 1, 10)])).toBe(false);
  });
});

describe("canClose", () => {
  it("is ok when nothing is draft or unserved and the balance is 0", () => {
    expect(canClose([line("a", 100, 1, "served"), line("b", 1, 1, "voided")], 100, 100)).toEqual({
      ok: true,
    });
  });

  it("lists every reason, in the database's order", () => {
    expect(canClose([line("a", 100, 1, "draft"), line("b", 100, 1, "ready")], 100, 40)).toEqual({
      ok: false,
      reasons: ["drafts", "unserved_lines", "balance"],
    });
  });

  it.each(["sent", "preparing", "ready"] as const)("blocks on a %s line", (status) => {
    expect(canClose([line("a", 100, 1, status)], 100, 100)).toEqual({
      ok: false,
      reasons: ["unserved_lines"],
    });
  });

  it("blocks on an overpaid balance too, and never counts tips", () => {
    expect(canClose([], 0, 5)).toEqual({ ok: false, reasons: ["balance"] });
    const lines = [line("a", 1000, 1, "served")];
    const s = billSummary(lines, [pay({ amount_minor: 1000, tip_minor: 200 })], []);
    expect(s.close).toEqual({ ok: true });
    expect(s.tipsMinor).toBe(200);
  });

  it("an empty order has a balance of 0 and can close", () => {
    expect(canClose([], 0, 0)).toEqual({ ok: true });
  });
});

describe("billSummary", () => {
  it("bundles the figures", () => {
    const lines = [line("beer", 1200, 3, "served")];
    const items = pay({ id: "pi", kind: "items", amount_minor: 2400, tip_minor: 100 });
    const s = billSummary(
      lines,
      [items],
      [{ payment_id: "pi", order_line_id: "beer", quantity: 2 }],
    );
    expect(s).toMatchObject({
      totalMinor: 3600,
      paidMinor: 2400,
      balanceMinor: 1200,
      tipsMinor: 100,
      paidUnits: { beer: 2 },
      close: { ok: false, reasons: ["balance"] },
    });
  });
});

describe("tipFromPercent", () => {
  it("rounds half up", () => {
    expect(tipFromPercent(1000, 10)).toBe(100);
    expect(tipFromPercent(1050, 10)).toBe(105);
    expect(tipFromPercent(1005, 10)).toBe(101); // 100.5 -> 101
    expect(tipFromPercent(1004, 10)).toBe(100); // 100.4 -> 100
    expect(tipFromPercent(1, 5)).toBe(0); // 0.05
    expect(tipFromPercent(10, 5)).toBe(1); // 0.5 -> 1
    expect(tipFromPercent(9, 5)).toBe(0); // 0.45
    expect(tipFromPercent(11, 5)).toBe(1); // 0.55
  });

  it("handles amounts that do not divide evenly", () => {
    expect(tipFromPercent(3334, 10)).toBe(333);
    expect(tipFromPercent(3333, 5)).toBe(167); // 166.65
    expect(tipFromPercent(18600, 5)).toBe(930);
  });

  it("is 0 for 0 and for 0 percent", () => {
    expect(tipFromPercent(0, 10)).toBe(0);
    expect(tipFromPercent(5000, 0)).toBe(0);
  });

  it("is exact near the int4 range", () => {
    expect(tipFromPercent(2147483647, 10)).toBe(214748365); // 214748364.7
    expect(tipFromPercent(2147483647, 5)).toBe(107374182); // 107374182.35
    expect(tipFromPercent(2147483645, 5)).toBe(107374182); // 107374182.25
    expect(tipFromPercent(2147483630, 5)).toBe(107374182); // 107374181.5 -> 182
    expect(tipFromPercent(2147483629, 5)).toBe(107374181); // 107374181.45
  });

  it("rejects values that are not whole amounts and percents", () => {
    expect(() => tipFromPercent(-1, 10)).toThrow(RangeError);
    expect(() => tipFromPercent(10.5, 10)).toThrow(RangeError);
    expect(() => tipFromPercent(100, 10.5)).toThrow(RangeError);
    expect(() => tipFromPercent(100, 101)).toThrow(RangeError);
    expect(() => tipFromPercent(Number.NaN, 10)).toThrow(RangeError);
  });
});

describe("cashChange", () => {
  it("is received minus amount plus tip", () => {
    expect(cashChange(20000, 18600, 1400)).toBe(0);
    expect(cashChange(25000, 18600, 1400)).toBe(5000);
  });
  it("is null below amount plus tip", () => {
    expect(cashChange(19999, 18600, 1400)).toBeNull();
    expect(cashChange(0, 100, 0)).toBeNull();
  });
});
