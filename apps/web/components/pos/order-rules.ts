import type { LineStatus, OrderStatus, TenantRole } from "@repo/shared";
import { allowedActions, canTransition } from "@/lib/domain/line-status";

/**
 * What the order screen may offer, derived from the role, the order and its lines. These only
 * decide which controls are shown or enabled; the database functions stay the authority and
 * refuse anything else. Line-level rules come from `allowedActions` (lib/domain/line-status.ts),
 * not from a copy of them here.
 */
type LineLike = { status: LineStatus };
type OrderLike = { status: OrderStatus; bill_requested_at: string | null };

export type OrderControls = {
  /** The role may change orders (owner, manager, waiter) and the order is open. */
  canWrite: boolean;
  /** Read-only because of the role (host), as opposed to a closed order. */
  roleReadOnly: boolean;
  canSend: boolean;
  draftCount: number;
  canToggleBill: boolean;
  billRequested: boolean;
  /** Spec AC 12: no sent line (voided ones count as sent). Payments are checked by the database. */
  canCancel: boolean;
};

/** May this role change orders at all? Asks `allowedActions` whether a draft line is editable. */
export function roleMayWrite(role: TenantRole): boolean {
  return allowedActions({ status: "draft" }, role).includes("edit");
}

/** May this role work a station display (start, ready, bump, recall)? Owner, manager, waiter and kitchen. */
export function roleMayWriteStation(role: TenantRole): boolean {
  return canTransition("sent", "preparing", role);
}

/** May this role switch a dish sold out? Owner, manager, host and waiter, not kitchen (`set_menu_item_available`). */
export function roleMayToggleAvailable(role: TenantRole): boolean {
  return role === "owner" || role === "manager" || role === "host" || role === "waiter";
}

export function orderControls(
  role: TenantRole,
  order: OrderLike | null,
  lines: readonly LineLike[],
): OrderControls {
  const roleOk = roleMayWrite(role);
  const open = order?.status === "open";
  const canWrite = roleOk && open;
  const draftCount = lines.filter((l) => l.status === "draft").length;
  return {
    canWrite,
    roleReadOnly: !roleOk,
    canSend: canWrite && draftCount > 0,
    draftCount,
    canToggleBill: canWrite,
    billRequested: Boolean(order?.bill_requested_at),
    canCancel: canWrite && lines.every((l) => l.status === "draft"),
  };
}

export const LINE_STATUS_LABELS: Record<LineStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  preparing: "Preparing",
  ready: "Ready",
  served: "Served",
  voided: "Voided",
};
