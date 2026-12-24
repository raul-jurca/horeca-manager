import type { LineStatus, PaymentKind, PaymentMethod } from "@repo/shared";

/*
 * The bill of one order (spec 003 AC 21-26, amendments 4 and 5). Pure: no framework imports, integer
 * minor units only. The database stays the authority (the functions recompute everything under a lock);
 * these functions show what the screen expects, and answer the same way the database does.
 */

export type BillLine = {
  id: string;
  unit_price_minor: number;
  quantity: number;
  status: LineStatus;
};

export type BillPayment = {
  id: string;
  kind: PaymentKind;
  method?: PaymentMethod;
  amount_minor: number;
  tip_minor: number;
  split_seq: number | null;
  split_part: number | null;
  voided_at: string | null;
};

export type BillPaymentLine = { payment_id: string; order_line_id: string; quantity: number };

/** Statuses of a line that is on the bill: sent to a station, or served; never draft or voided. */
export const BILLABLE_STATUSES = [
  "sent",
  "preparing",
  "ready",
  "served",
] as const satisfies readonly LineStatus[];

export function isBillable(line: Pick<BillLine, "status">): boolean {
  return (BILLABLE_STATUSES as readonly LineStatus[]).includes(line.status);
}

/** A payment that counts: not voided. A replayed key whose payment was voided later is not paid. */
export function isActivePayment(payment: Pick<BillPayment, "voided_at">): boolean {
  return payment.voided_at === null;
}

/** Sum of unit price x quantity over the billable lines. */
export function billTotal(
  lines: readonly Pick<BillLine, "unit_price_minor" | "quantity" | "status">[],
): number {
  return lines.filter(isBillable).reduce((sum, l) => sum + l.unit_price_minor * l.quantity, 0);
}

/** Sum of `amount_minor` over payments that are not voided. Tips are not part of it. */
export function paidTotal(
  payments: readonly Pick<BillPayment, "amount_minor" | "voided_at">[],
): number {
  return payments.filter(isActivePayment).reduce((sum, p) => sum + p.amount_minor, 0);
}

/** Sum of `tip_minor` over payments that are not voided. Tips never touch the balance. */
export function tipsTotal(
  payments: readonly Pick<BillPayment, "tip_minor" | "voided_at">[],
): number {
  return payments.filter(isActivePayment).reduce((sum, p) => sum + p.tip_minor, 0);
}

/** What is still to pay: total minus paid. Tips are never part of it. */
export function billBalance(lines: readonly BillLine[], payments: readonly BillPayment[]): number {
  return billTotal(lines) - paidTotal(payments);
}

// ------------------------------------------------------------------ paid units

/**
 * Paid units per line (amendment 4 AC 4): the quantities of `payment_lines` whose payment is not
 * voided. A line with no entry has none paid.
 */
export function paidUnitsByLine(
  payments: readonly BillPayment[],
  paymentLines: readonly BillPaymentLine[],
): Map<string, number> {
  const active = new Set(payments.filter(isActivePayment).map((p) => p.id));
  const units = new Map<string, number>();
  for (const pl of paymentLines) {
    if (!active.has(pl.payment_id)) continue;
    const key = pl.order_line_id;
    units.set(key, (units.get(key) ?? 0) + pl.quantity);
  }
  return units;
}

export type LinePaidState = "unpaid" | "partly_paid" | "paid";

/** "Paid" when every unit is covered, "n of q paid" (partly) when some are. */
export function linePaidState(quantity: number, paidUnits: number): LinePaidState {
  if (paidUnits <= 0) return "unpaid";
  return paidUnits >= quantity ? "paid" : "partly_paid";
}

/** Units of a line that no payment covers yet. */
export function unpaidUnits(line: Pick<BillLine, "quantity">, paidUnits: number): number {
  return Math.max(0, line.quantity - paidUnits);
}

// ---------------------------------------------------------------- item payment

export type ItemSelection = { order_line_id: string; quantity: number };

export type ItemPaymentResult =
  | { ok: true; amountMinor: number }
  | {
      ok: false;
      reason:
        | "empty"
        | "invalid_quantity"
        | "duplicate_line"
        | "unknown_line"
        | "not_payable"
        | "already_paid"
        | "zero_amount";
      lineId?: string;
    };

/**
 * The amount of an item payment (amendment 4 AC 3-5): unit price x units, summed. It mirrors the
 * database's checks: only lines that are sent, not voided and not draft; never more than a line's
 * unpaid units. The client shows this amount; it never sends it.
 */
export function itemPaymentAmount(
  lines: readonly BillLine[],
  paidUnits: ReadonlyMap<string, number>,
  selection: readonly ItemSelection[],
): ItemPaymentResult {
  if (selection.length === 0) return { ok: false, reason: "empty" };
  const seen = new Set<string>();
  let amount = 0;
  for (const pick of selection) {
    if (!Number.isInteger(pick.quantity) || pick.quantity < 1) {
      return { ok: false, reason: "invalid_quantity", lineId: pick.order_line_id };
    }
    if (seen.has(pick.order_line_id)) {
      return { ok: false, reason: "duplicate_line", lineId: pick.order_line_id };
    }
    seen.add(pick.order_line_id);
    const line = lines.find((l) => l.id === pick.order_line_id);
    if (!line) return { ok: false, reason: "unknown_line", lineId: pick.order_line_id };
    if (!isBillable(line)) return { ok: false, reason: "not_payable", lineId: pick.order_line_id };
    if (pick.quantity > unpaidUnits(line, paidUnits.get(line.id) ?? 0)) {
      return { ok: false, reason: "already_paid", lineId: pick.order_line_id };
    }
    amount += pick.quantity * line.unit_price_minor;
  }
  if (amount <= 0) return { ok: false, reason: "zero_amount" };
  return { ok: true, amountMinor: amount };
}

// ----------------------------------------------------------------- equal split

export const MIN_PARTS = 2;
export const MAX_PARTS = 20;

/** Can the remaining balance be split into `parts` (amendment 4 AC 6)? */
export function canSplit(balanceMinor: number, parts: number): boolean {
  return (
    Number.isInteger(parts) &&
    parts >= MIN_PARTS &&
    parts <= MAX_PARTS &&
    balanceMinor > 0 &&
    balanceMinor >= parts
  );
}

export type SplitState = { parts: number; seq: number };

export type SplitPart = {
  /** 1..parts */
  part: number;
  paid: boolean;
  /** Unpaid: its current share. Paid: what it was paid with. */
  amountMinor: number;
  /** The payment that paid it, when paid. */
  paymentId: string | null;
  method: PaymentMethod | null;
  tipMinor: number;
};

/** The active payment of one part of the current split, if any. */
function partPayment(
  payments: readonly BillPayment[],
  seq: number,
  part: number,
): BillPayment | undefined {
  return payments.find(
    (p) =>
      p.kind === "equal_part" && isActivePayment(p) && p.split_seq === seq && p.split_part === part,
  );
}

/**
 * The parts of an equal split (amendment 4 AC 7 and 10). Paid parts keep the amount they were paid
 * with. The unpaid parts share the current remaining balance in part order, and the remainder goes one
 * minor unit each to the first unpaid parts, so the parts always add up exactly. Called again after any
 * change of the balance, it is also the "recompute" of AC 10.
 *
 * `balanceMinor` is the remaining balance now (total minus every payment that is not voided).
 */
export function equalSplitParts(
  split: SplitState,
  balanceMinor: number,
  payments: readonly BillPayment[],
): SplitPart[] {
  const paidBy = Array.from({ length: split.parts }, (_, i) =>
    partPayment(payments, split.seq, i + 1),
  );
  const unpaidCount = paidBy.filter((p) => p === undefined).length;
  const remaining = Math.max(0, balanceMinor);
  const base = unpaidCount > 0 ? Math.floor(remaining / unpaidCount) : 0;
  const extra = unpaidCount > 0 ? remaining % unpaidCount : 0;

  let unpaidRank = 0;
  return paidBy.map((payment, i) => {
    if (payment) {
      return {
        part: i + 1,
        paid: true,
        amountMinor: payment.amount_minor,
        paymentId: payment.id,
        method: payment.method ?? null,
        tipMinor: payment.tip_minor,
      };
    }
    unpaidRank += 1;
    return {
      part: i + 1,
      paid: false,
      amountMinor: base + (unpaidRank <= extra ? 1 : 0),
      paymentId: null,
      method: null,
      tipMinor: 0,
    };
  });
}

/**
 * Must the split clear itself (amendment 4 AC 10)? When unpaid parts remain and the balance is smaller
 * than their number, or when every part is paid but a balance is left. The database does it in the same
 * transaction; the screen then shows "Pay the rest".
 */
export function splitShouldClear(
  split: SplitState,
  balanceMinor: number,
  payments: readonly BillPayment[],
): boolean {
  const unpaid = equalSplitParts(split, balanceMinor, payments).filter((p) => !p.paid).length;
  return (unpaid > 0 && balanceMinor < unpaid) || (unpaid === 0 && balanceMinor > 0);
}

/** "Clear split" is allowed only while no part of the current split is paid (AC 9). */
export function canClearSplit(split: SplitState, payments: readonly BillPayment[]): boolean {
  return !payments.some(
    (p) => p.kind === "equal_part" && isActivePayment(p) && p.split_seq === split.seq,
  );
}

// ------------------------------------------------------------------------ close

export type CloseReason = "drafts" | "unserved_lines" | "balance";

export type CanClose = { ok: true } | { ok: false; reasons: CloseReason[] };

/**
 * Can the order be closed (spec 003 AC 26)? Same reasons, in the same order, as the database's
 * `cannot_close` detail: draft lines, lines still sent/preparing/ready, and a balance that is not 0.
 * Tips never count.
 */
export function canClose(
  lines: readonly Pick<BillLine, "status">[],
  total: number,
  paid: number,
): CanClose {
  const reasons: CloseReason[] = [];
  if (lines.some((l) => l.status === "draft")) reasons.push("drafts");
  if (lines.some((l) => l.status === "sent" || l.status === "preparing" || l.status === "ready")) {
    reasons.push("unserved_lines");
  }
  if (total !== paid) reasons.push("balance");
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}

// ---------------------------------------------------------------------- summary

export type BillSummary = {
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  tipsMinor: number;
  /** Paid units per line id (only lines with some). */
  paidUnits: Record<string, number>;
  close: CanClose;
};

/** The bill figures of one order in one pass. `lines` is every line of the order (drafts and voided too). */
export function billSummary(
  lines: readonly BillLine[],
  payments: readonly BillPayment[],
  paymentLines: readonly BillPaymentLine[],
): BillSummary {
  const totalMinor = billTotal(lines);
  const paidMinor = paidTotal(payments);
  return {
    totalMinor,
    paidMinor,
    balanceMinor: totalMinor - paidMinor,
    tipsMinor: tipsTotal(payments),
    paidUnits: Object.fromEntries(paidUnitsByLine(payments, paymentLines)),
    close: canClose(lines, totalMinor, paidMinor),
  };
}

// ------------------------------------------------------------------------- tips

/**
 * A percentage tip, rounded half up to the minor unit, in integers only (amendment 5 AC 8):
 * floor((amount * percent + 50) / 100). The browser computes it from the displayed amount; the server
 * stores the value it receives and never recomputes it.
 */
export function tipFromPercent(amountMinor: number, percent: number): number {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) {
    throw new RangeError("amountMinor must be a non-negative integer");
  }
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new RangeError("percent must be an integer from 0 to 100");
  }
  return Math.floor((amountMinor * percent + 50) / 100);
}

/**
 * Cash change (amendment 4 AC 1, amendment 5 AC 5): received minus (amount + tip), or null when the
 * received amount is below amount + tip. Calculated on screen, never stored.
 */
export function cashChange(
  receivedMinor: number,
  amountMinor: number,
  tipMinor: number,
): number | null {
  const due = amountMinor + tipMinor;
  return receivedMinor >= due ? receivedMinor - due : null;
}
