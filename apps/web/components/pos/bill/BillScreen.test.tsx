// @vitest-environment jsdom
import type { Order, OrderLine, Payment, PaymentLine, TenantRole } from "@repo/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { billSummary, equalSplitParts } from "@/lib/domain/bill";
import { posError } from "@/lib/pos/errors";
import type { BillView } from "@/lib/pos/types";
import { FORMAT, makeLine, makeOrder } from "../fixtures";

const m = vi.hoisted(() => ({
  recordPayment: vi.fn(),
  setSplit: vi.fn(),
  clearSplit: vi.fn(),
  voidPayment: vi.fn(),
  closeOrder: vi.fn(),
  getBillAction: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/app/r/[tenant]/pos/bill-actions", () => ({
  recordPayment: m.recordPayment,
  setSplit: m.setSplit,
  clearSplit: m.clearSplit,
  voidPayment: m.voidPayment,
  closeOrder: m.closeOrder,
  getBillAction: m.getBillAction,
}));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({ useTenantChannel: () => "live" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }) }));

import { BillScreen } from "./BillScreen";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line = (n: number, over: Partial<OrderLine> = {}) =>
  makeLine({
    id: ID(n),
    status: "served",
    quantity: 1,
    unit_price_minor: 1000,
    name: `Item ${n}`,
    ...over,
  });

function payment(n: number, over: Partial<Payment> = {}): Payment {
  return {
    id: ID(100 + n),
    tenant_id: ID(1),
    order_id: ID(1),
    amount_minor: 1000,
    tip_minor: 0,
    kind: "amount",
    split_seq: null,
    split_part: null,
    method: "card",
    client_key: ID(200 + n),
    created_by: ID(1),
    created_at: "2026-12-24T10:00:00.000Z",
    updated_at: "2026-12-24T10:00:00.000Z",
    voided_by: null,
    void_reason: null,
    voided_at: null,
    ...over,
  };
}

function bill(
  lines: OrderLine[],
  opts: { payments?: Payment[]; paymentLines?: PaymentLine[]; order?: Partial<Order> } = {},
): BillView {
  const payments = opts.payments ?? [];
  const paymentLines = opts.paymentLines ?? [];
  const order = makeOrder({ id: ID(1), version: 5, ...opts.order });
  const summary = billSummary(lines, payments, paymentLines);
  return {
    tenantId: ID(1),
    format: FORMAT,
    serverTime: "2026-12-24T10:00:00.000Z",
    table: { id: ID(9), label: "7" },
    order,
    lines,
    payments,
    paymentLines,
    summary,
    splitParts:
      order.split_parts === null
        ? null
        : equalSplitParts(
            { parts: order.split_parts, seq: order.split_seq },
            summary.balanceMinor,
            payments,
          ),
  };
}

const pl = (payment_id: string, order_line_id: string, quantity: number): PaymentLine => ({
  id: ID(300 + quantity),
  tenant_id: ID(1),
  payment_id,
  order_line_id,
  quantity,
  created_at: "2026-12-24T10:00:00.000Z",
  updated_at: "2026-12-24T10:00:00.000Z",
});

function setup(view: BillView, role: TenantRole = "waiter", historyHref?: string | null) {
  return render(
    <BillScreen
      slug="bistro"
      initial={view}
      role={role}
      mapHref="/pos"
      orderHref="/pos/tables/x"
      historyHref={historyHref}
    />,
  );
}
const btn = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  m.getBillAction.mockResolvedValue({ ok: true, data: null });
  m.getBillAction.mockImplementation(async () => ({ ok: true, data: current }));
});
afterEach(cleanup);
let current: BillView;

describe("BillScreen figures and paid marks", () => {
  it("shows total, paid and balance and the paid marks on lines", () => {
    const l1 = line(1, { quantity: 3, unit_price_minor: 1200, name: "Beer" });
    const l2 = line(2, { name: "Soup", unit_price_minor: 2000 });
    const p = payment(1, { kind: "items", amount_minor: 2400 });
    const p2 = payment(2, { kind: "items", amount_minor: 2000 });
    setup(
      bill([l1, l2], {
        payments: [p, p2],
        paymentLines: [pl(p.id, l1.id, 2), pl(p2.id, l2.id, 1)],
      }),
    );
    expect(screen.getByTestId("bill-total").textContent).toMatch(/56,00/);
    expect(screen.getByTestId("bill-paid").textContent).toMatch(/44,00/);
    expect(screen.getByTestId("bill-balance").textContent).toMatch(/12,00/);
    const rows = screen.getAllByTestId("bill-line");
    expect(within(rows[0]!).getByText("2 of 3 paid")).toBeTruthy();
    expect(within(rows[1]!).getByText("Paid")).toBeTruthy();
  });

  it("treats a voided payment as not paid", () => {
    const l = line(1, { name: "Soup" });
    const p = payment(1, {
      kind: "items",
      voided_at: "2026-12-24T10:05:00.000Z",
      void_reason: "wrong",
    });
    setup(bill([l], { payments: [p], paymentLines: [pl(p.id, l.id, 1)] }));
    expect(screen.getByTestId("bill-balance").textContent).toMatch(/10,00/);
    expect(within(screen.getByTestId("bill-line")).queryByText("Paid")).toBeNull();
    expect(screen.getByText(/Voided: wrong/)).toBeTruthy();
  });

  it("shows the fiscal receipt hint as plain text", () => {
    setup(bill([line(1)]));
    expect(screen.getByText("The fiscal receipt is issued from the cash register.")).toBeTruthy();
  });
});

describe("BillScreen order history link (spec 006 amendment 1)", () => {
  const href = "/manage/activity/orders/o1";
  const link = () => screen.queryByRole("link", { name: /Order history/ });

  it.each(["owner", "manager"] as const)("shows it to the %s, into Admin", (role) => {
    setup(bill([line(1)]), role, href);
    expect(link()?.getAttribute("href")).toBe(href);
    expect(link()?.textContent).toBe("History");
  });

  it.each(["waiter", "host", "kitchen"] as const)(
    "hides it from the %s, even if given a link",
    (role) => {
      setup(bill([line(1)]), role, href);
      expect(link()).toBeNull();
    },
  );

  it("hides it when the page passes no link", () => {
    setup(bill([line(1)]), "owner", null);
    expect(link()).toBeNull();
  });
});

describe("BillScreen paying by item", () => {
  it("limits the selection to unpaid units and pays them with the tip", async () => {
    const beer = line(1, { quantity: 3, unit_price_minor: 1200, name: "Beer" });
    const p = payment(1, { kind: "items", amount_minor: 1200 });
    current = bill([beer], { payments: [p], paymentLines: [pl(p.id, beer.id, 1)] });
    m.recordPayment.mockResolvedValue({ ok: true, data: payment(2) });
    setup(current);
    fireEvent.click(btn("By item"));
    const more = btn("One more Beer");
    fireEvent.click(more);
    fireEvent.click(more);
    expect(more.disabled).toBe(true); // 2 unpaid units left
    expect(screen.getByText("2 units selected")).toBeTruthy();
    fireEvent.click(btn("Custom"));
    fireEvent.change(screen.getByLabelText("Custom"), { target: { value: "6" } });
    expect(btn(/^Pay \d/).textContent).toMatch(/30,00/); // 24,00 + 6,00
    fireEvent.click(btn(/^Pay \d/));
    await waitFor(() => expect(m.recordPayment).toHaveBeenCalled());
    const [slug, input] = m.recordPayment.mock.calls[0]!;
    expect(slug).toBe("bistro");
    expect(input).toMatchObject({
      kind: "items",
      order_id: ID(1),
      method: "card",
      tip_minor: 600,
      lines: [{ order_line_id: beer.id, quantity: 2 }],
    });
    expect(input).not.toHaveProperty("amount_minor");
    expect(typeof input.client_key).toBe("string");
  });

  it("offers no selection on a fully paid line", () => {
    const l = line(1, { name: "Soup" });
    const p = payment(1, { kind: "items" });
    setup(bill([l], { payments: [p], paymentLines: [pl(p.id, l.id, 1)] }));
    fireEvent.click(btn("By item"));
    expect(screen.queryByRole("button", { name: "One more Soup" })).toBeNull();
  });
});

describe("BillScreen pay the rest", () => {
  it("sends the whole balance with kind amount", async () => {
    current = bill([line(1, { unit_price_minor: 18600 })]);
    m.recordPayment.mockResolvedValue({ ok: true, data: payment(2) });
    setup(current);
    fireEvent.click(btn("Custom"));
    fireEvent.change(screen.getByLabelText("Custom"), { target: { value: "14" } });
    fireEvent.click(btn("Card"));
    fireEvent.click(btn(/^Pay \d/));
    await waitFor(() => expect(m.recordPayment).toHaveBeenCalled());
    expect(m.recordPayment.mock.calls[0]![1]).toMatchObject({
      kind: "amount",
      amount_minor: 18600,
      tip_minor: 1400,
      method: "card",
    });
  });
});

describe("BillScreen equal split", () => {
  it("splits the balance into the chosen number of parts", async () => {
    current = bill([line(1, { unit_price_minor: 10000 })]);
    m.setSplit.mockResolvedValue({ ok: true, data: makeOrder() });
    setup(current);
    fireEvent.click(btn("Equal split"));
    fireEvent.click(btn("More parts"));
    fireEvent.click(btn("Split equally"));
    await waitFor(() => expect(m.setSplit).toHaveBeenCalled());
    expect(m.setSplit.mock.calls[0]![1]).toEqual({
      order_id: ID(1),
      parts: 3,
      expected_version: 5,
    });
  });

  it("shows parts as Open or Paid with the method, current amounts, and pays a part with its seq", async () => {
    const l = line(1, { unit_price_minor: 10001 });
    const paid = payment(1, {
      kind: "equal_part",
      split_seq: 2,
      split_part: 1,
      amount_minor: 3334,
      method: "cash",
    });
    current = bill([l], { payments: [paid], order: { split_parts: 3, split_seq: 2 } });
    m.recordPayment.mockResolvedValue({ ok: true, data: payment(2) });
    setup(current);
    const parts = screen.getAllByTestId("split-part");
    expect(parts).toHaveLength(3);
    expect(within(parts[0]!).getByText("Paid · Cash")).toBeTruthy();
    expect(within(parts[1]!).getByText("Open")).toBeTruthy();
    expect(parts[1]!.textContent).toMatch(/33,34/);
    expect(parts[2]!.textContent).toMatch(/33,33/);
    // no item lists and no mode switch during a split
    expect(screen.queryByRole("button", { name: "By item" })).toBeNull();
    fireEvent.click(btn("Pay part 2"));
    fireEvent.click(btn("10%"));
    fireEvent.click(btn(/^Pay \d/));
    await waitFor(() => expect(m.recordPayment).toHaveBeenCalled());
    expect(m.recordPayment.mock.calls[0]![1]).toMatchObject({
      kind: "equal_part",
      split_seq: 2,
      split_part: 2,
      amount_minor: 3334,
      tip_minor: 333,
    });
  });

  it("offers Clear split only while no part is paid, otherwise explains", () => {
    const l = line(1, { unit_price_minor: 9000 });
    current = bill([l], { order: { split_parts: 3, split_seq: 1 } });
    const { unmount } = setup(current);
    expect(screen.getByRole("button", { name: "Clear split" })).toBeTruthy();
    unmount();
    const paid = payment(1, {
      kind: "equal_part",
      split_seq: 1,
      split_part: 1,
      amount_minor: 3000,
    });
    setup(bill([l], { payments: [paid], order: { split_parts: 3, split_seq: 1 } }));
    expect(screen.queryByRole("button", { name: "Clear split" })).toBeNull();
    expect(screen.getByText("A part is already paid. Void it or pay the rest")).toBeTruthy();
  });

  it("says the split finished when every part is paid and a balance is left", () => {
    const l = line(1, { unit_price_minor: 10000 });
    const ps = [1, 2].map((i) =>
      payment(i, { kind: "equal_part", split_seq: 1, split_part: i, amount_minor: 3000 }),
    );
    setup(bill([l], { payments: ps, order: { split_parts: null, split_seq: 1 } }));
    expect(screen.getByText(/Split finished/).textContent).toMatch(
      /Split finished, 40,00\s+lei left to pay/,
    );
  });

  it("refreshes on part_amount_changed and says so", async () => {
    const l = line(1, { unit_price_minor: 10000 });
    current = bill([l], { order: { split_parts: 2, split_seq: 1 } });
    m.recordPayment.mockResolvedValue({
      ok: false,
      error: { ...posError("part_amount_changed"), amountMinor: 4000 },
    });
    setup(current);
    fireEvent.click(btn("Pay part 1"));
    fireEvent.click(btn(/^Pay \d/));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(/The split changed, refreshed/),
    );
    expect(screen.getByRole("alert").textContent).toMatch(/40,00/);
    expect(m.getBillAction).toHaveBeenCalled();
  });

  it("keeps a percentage tip in step with a refreshed amount, and Custom as typed", async () => {
    const l = line(1, { unit_price_minor: 10000 });
    current = bill([l], { order: { split_parts: 2, split_seq: 1 } });
    m.recordPayment.mockResolvedValue({
      ok: false,
      error: { ...posError("part_amount_changed"), amountMinor: 4000 },
    });
    setup(current);
    fireEvent.click(btn("Pay part 1"));
    fireEvent.click(btn("10%"));
    expect(btn(/^Pay \d/).textContent).toMatch(/55,00/);
    current = bill([line(1, { unit_price_minor: 8000 })], {
      order: { split_parts: 2, split_seq: 1 },
    });
    fireEvent.click(btn(/^Pay \d/));
    await waitFor(() => expect(btn(/^Pay \d/).textContent).toMatch(/44,00/)); // 40 + 10%
  });

  it("shows the re-split blocked message", async () => {
    current = bill([line(1, { unit_price_minor: 9000 })]);
    m.setSplit.mockResolvedValue({ ok: false, error: posError("split_active") });
    setup(current);
    fireEvent.click(btn("Equal split"));
    fireEvent.click(btn("Split equally"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(
        /A part is already paid. Void it or pay the rest/,
      ),
    );
  });
});

describe("BillScreen close, void and roles", () => {
  it("disables Close with reasons as text, enables it at balance 0", async () => {
    const draft = line(1, { status: "draft" });
    const sent = line(2, { status: "sent" });
    const { unmount } = setup(bill([draft, sent]));
    expect(btn("Close order").disabled).toBe(true);
    expect(screen.getByText("The balance must be 0.")).toBeTruthy();
    expect(screen.getByText("Every item must be served or voided.")).toBeTruthy();
    unmount();

    const l = line(3);
    const p = payment(1, { amount_minor: 1000 });
    current = bill([l], { payments: [p] });
    m.closeOrder.mockResolvedValue({ ok: true, data: makeOrder() });
    setup(current);
    expect(btn("Close order").disabled).toBe(false);
    fireEvent.click(btn("Close order"));
    await waitFor(() =>
      expect(m.closeOrder).toHaveBeenCalledWith("bistro", { order_id: ID(1), expected_version: 5 }),
    );
    await waitFor(() => expect(m.push).toHaveBeenCalledWith("/pos"));
  });

  it("lets a manager void a payment with a reason, and a waiter cannot", async () => {
    const p = payment(1);
    current = bill([line(1)], { payments: [p] });
    m.voidPayment.mockResolvedValue({ ok: true, data: p });
    const { unmount } = setup(current, "waiter");
    expect(screen.queryByRole("button", { name: "Void payment" })).toBeNull();
    unmount();
    setup(current, "manager");
    fireEvent.click(btn("Void payment"));
    fireEvent.submit(screen.getByLabelText("Reason (required)").closest("form")!);
    expect(screen.getByRole("alert").textContent).toBe("! Enter a reason.");
    fireEvent.change(screen.getByLabelText("Reason (required)"), {
      target: { value: "wrong card" },
    });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Void payment" }),
    );
    await waitFor(() =>
      expect(m.voidPayment).toHaveBeenCalledWith("bistro", {
        payment_id: p.id,
        reason: "wrong card",
      }),
    );
  });

  it("is read-only for a host", () => {
    setup(bill([line(1)]), "host");
    expect(screen.queryByRole("button", { name: "Close order" })).toBeNull();
    expect(screen.getByText(/can view the bill but not change it/)).toBeTruthy();
  });

  it("goes back to the map when the order is closed elsewhere", async () => {
    current = bill([line(1)]);
    m.getBillAction.mockResolvedValue({ ok: true, data: null });
    m.recordPayment.mockResolvedValue({ ok: false, error: posError("order_not_open") });
    setup(current);
    fireEvent.click(btn(/^Pay \d/));
    await waitFor(() => expect(m.push).toHaveBeenCalledWith("/pos"));
  });

  it("shows an overpayment message with what is left", async () => {
    current = bill([line(1)]);
    m.recordPayment.mockResolvedValue({
      ok: false,
      error: { ...posError("overpayment"), amountMinor: 500 },
    });
    setup(current);
    fireEvent.click(btn(/^Pay \d/));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(
        /higher than the remaining balance \(5,00/,
      ),
    );
  });
});
