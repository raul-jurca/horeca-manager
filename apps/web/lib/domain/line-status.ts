import type { LineStatus, TenantRole } from "@repo/shared";

/**
 * Who may move an order line where (spec 003, AC 11). Pure: no framework imports.
 *
 * Mirrors supabase/migrations/20261224000000_pos.sql as amended by 20270106000100_kitchen_role.sql; the database stays the authority:
 * - `pos_set_line_status`: owner, manager, waiter;
 *   sent -> preparing, sent|preparing -> ready, sent|preparing|ready -> served.
 *   The station transitions (preparing, ready) also accept kitchen (migration 20270106000100); served does not.
 * - `pos_void_line`: owner, manager; sent|preparing|ready -> voided.
 * - `pos_edit_line` / `pos_remove_line`: owner, manager, waiter; draft lines only.
 * The host role may do none of these; kitchen only the station transitions.
 *
 * Out of scope: ticket-level operations (`pos_set_ticket_status`, `pos_bump_ticket`) and order
 * context. Every write also needs an open order (`order_not_open`), and a void can still be
 * refused with `void_payment_first`; the action result surfaces those.
 */
export type LineAction = "edit" | "remove" | "preparing" | "ready" | "served" | "void";

const WRITERS: readonly TenantRole[] = ["owner", "manager", "waiter"];
const STATION_WRITERS: readonly TenantRole[] = [...WRITERS, "kitchen"];
const VOIDERS: readonly TenantRole[] = ["owner", "manager"];

/** Statuses a line can move to with `pos_set_line_status`, keyed by target. */
const SET_STATUS_FROM = {
  preparing: ["sent"],
  ready: ["sent", "preparing"],
  served: ["sent", "preparing", "ready"],
} as const satisfies Record<string, readonly LineStatus[]>;

const LIVE_STATUSES: readonly LineStatus[] = ["sent", "preparing", "ready"];

/** Line-to-line transition (status changes only; edit and remove are in `allowedActions`). */
export function canTransition(from: LineStatus, to: LineStatus, role: TenantRole): boolean {
  if (to === "voided") return VOIDERS.includes(role) && LIVE_STATUSES.includes(from);
  if (to === "preparing" || to === "ready" || to === "served") {
    const roles = to === "served" ? WRITERS : STATION_WRITERS;
    return roles.includes(role) && (SET_STATUS_FROM[to] as readonly LineStatus[]).includes(from);
  }
  return false;
}

/** Actions a role may offer on a line in its current status. */
export function allowedActions(line: { status: LineStatus }, role: TenantRole): LineAction[] {
  const actions: LineAction[] = [];
  if (WRITERS.includes(role) && line.status === "draft") actions.push("edit", "remove");
  if (canTransition(line.status, "preparing", role)) actions.push("preparing");
  if (canTransition(line.status, "ready", role)) actions.push("ready");
  if (canTransition(line.status, "served", role)) actions.push("served");
  if (canTransition(line.status, "voided", role)) actions.push("void");
  return actions;
}
