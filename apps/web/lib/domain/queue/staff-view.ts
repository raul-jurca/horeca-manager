import type { QueueFreeTable, TenantRole } from "@repo/shared";
import { estimateQueue, type QueueEtaInputs } from "./eta";

/**
 * Pure rules behind `/pos/queue` (spec 005 AC 7, 10): who sees what, how the table picker is ordered, how long a
 * group has waited, and what a new walk-in would get. No React, no Next.js.
 */

const SETTINGS_ROLES: readonly TenantRole[] = ["owner", "manager"];

/** Owner and manager edit the settings (AC 10); host and waiter never see the form. */
export function roleMayEditQueueSettings(role: TenantRole): boolean {
  return SETTINGS_ROLES.includes(role);
}

/**
 * Free tables in the order the picker shows them: the group's preferred area first, then the server's order
 * (smallest first). Reserved tables keep their place; staff may still pick them (AC 7). Stable.
 */
export function orderTablesForEntry(
  tables: readonly QueueFreeTable[],
  preferredAreaId: string | null,
): QueueFreeTable[] {
  if (!preferredAreaId) return [...tables];
  const inArea = tables.filter((t) => t.area_id === preferredAreaId);
  const elsewhere = tables.filter((t) => t.area_id !== preferredAreaId);
  return [...inArea, ...elsewhere];
}

/**
 * The table to preselect: the one the host intended when calling (if still offered), else the first of the
 * ordered list that is not reserved soon, else the first.
 */
export function defaultTableId(
  ordered: readonly QueueFreeTable[],
  calledTableId: string | null,
): string | null {
  if (calledTableId && ordered.some((t) => t.table_id === calledTableId)) return calledTableId;
  return (ordered.find((t) => t.reserved_at === null) ?? ordered[0])?.table_id ?? null;
}

/** Whole minutes since an instant, never negative; `nowMs` is server time. */
export function waitedMinutes(joinedAt: string, nowMs: number): number {
  const joined = Date.parse(joinedAt);
  if (Number.isNaN(joined)) return 0;
  return Math.max(0, Math.floor((nowMs - joined) / 60_000));
}

/** The place and estimate a walk-in with this party and preference would get (AC 7 "preview"). */
export type WalkInPreview = {
  /** 1 = next. */
  position: number;
  /** Minutes (a multiple of 5); null: no table can ever fit this party. */
  eta_minutes: number | null;
};

export function previewWalkIn(
  inputs: QueueEtaInputs,
  party: number,
  areaId: string | null,
  nowMs: number,
): WalkInPreview | null {
  const position = inputs.entries.reduce((max, e) => Math.max(max, e.position), 0) + 1;
  try {
    const rows = estimateQueue(
      { ...inputs, entries: [...inputs.entries, { party, area_id: areaId, position }] },
      nowMs,
    );
    return {
      position,
      eta_minutes: rows.find((r) => r.position === position)?.eta_minutes ?? null,
    };
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

/** May a waiting entry move up or down? `rank` is 1 for the next group; `lastRank` is the last waiting rank. */
export function moveOptions(
  status: "waiting" | "called",
  rank: number | null,
  lastRank: number,
): { up: boolean; down: boolean } {
  if (status !== "waiting" || rank === null) return { up: false, down: false };
  return { up: rank > 1, down: rank < lastRank };
}

/** Validate the walk-in's party text: 1 to `max`, digits only. */
export function parseParty(text: string, max: number): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= max ? n : null;
}

/** Validate a settings number field; null when it is not a whole number in range. */
export function parseBounded(text: string, min: number, max: number): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= max ? n : null;
}
