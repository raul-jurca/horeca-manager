import { POS_ERROR_CODES } from "@repo/shared";
import type { PosActionError, PosActionErrorCode } from "./types";

/**
 * Human text per code. `forbidden` comes back as a value only when the database refuses (the app
 * layer's `requireMember` throws a 403 boundary instead, so a UI never sees it from there).
 */
export const POS_ERROR_MESSAGES: Record<PosActionErrorCode, string> = {
  forbidden: "Your role is not allowed to do this.",
  invalid_input: "Some of the values are not valid.",
  stale_version: "This order changed, refreshed.",
  invalid_transition: "That change is not allowed for this item right now.",
  void_payment_first: "Void a payment first.",
  overpayment: "The amount is higher than the remaining balance.",
  cannot_close: "The order cannot be closed yet.",
  cannot_cancel: "An order with sent items or payments cannot be cancelled.",
  idempotency_conflict: "That request was already used with different values.",
  unavailable_item: "This item is sold out.",
  order_not_open: "This order is already closed or cancelled.",
  not_found: "Not found.",
  already_paid: "Some of those items are already paid.",
  part_already_paid: "That part is already paid.",
  split_active: "The bill is split. Use the parts, or clear the split first.",
  invalid_split: "The bill cannot be split that way.",
  invalid_amount: "The amount must be the whole remaining balance.",
  part_amount_changed: "The split changed, refreshed.",
  internal: "Something went wrong. Try again.",
};

export function posError(code: PosActionErrorCode, detail?: string | null): PosActionError {
  return detail
    ? { code, message: POS_ERROR_MESSAGES[code], detail }
    : { code, message: POS_ERROR_MESSAGES[code] };
}

const KNOWN = new Set<string>(Object.keys(POS_ERROR_CODES));

/**
 * Map a PostgREST error from a POS function to an action error. The stable `message` is the
 * code (see the migration header); anything else (network, permissions, unknown) becomes
 * `internal` without leaking the raw text.
 */
export function mapPosError(
  err: { message?: string | null; details?: string | null } | null | undefined,
): PosActionError {
  const message = err?.message ?? "";
  if (KNOWN.has(message)) return posError(message as PosActionErrorCode, err?.details);
  return posError("internal");
}
