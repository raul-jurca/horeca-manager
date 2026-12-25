import { QUEUE_NAME_MAX, queueJoinInputSchema, type QueueScreenRow } from "@repo/shared";
import type { QueueActionError } from "@/lib/queue/types";
import { queueCopy } from "@/lib/copy/queue";
import { estimateQueue, type EntryEstimate, type QueueEtaInputs } from "./eta";
import { createServerClock } from "./server-clock";

/**
 * Pure helpers of the guest queue screens (spec 005 AC 2, 3, 4, 8). No React, no clock reads: time is always
 * the `server_now` of the inputs, never the device's.
 */

// ---------------------------------------------------------------- estimates

/**
 * What a NEW party of `party` (with an area preference, or null for anywhere) would wait right now: the
 * estimate function over the same inputs, with that party appended at the end of the waiting entries. This keeps
 * every number on screen coming from `estimateQueue`. `minutes` is null when no table can ever fit the party
 * ("ask the staff"); the whole result is null when the inputs are unreadable.
 */
export function estimateForNewParty(
  inputs: QueueEtaInputs,
  party: number,
  areaId: string | null,
): { minutes: number | null } | null {
  try {
    const last = inputs.entries.reduce((max, e) => Math.max(max, e.position), 0);
    const entries = [...inputs.entries, { party, area_id: areaId, position: last + 1 }];
    const now = createServerClock(inputs.server_now).now();
    const mine = estimateQueue({ ...inputs, entries }, now).find((e) => e.position === last + 1);
    return { minutes: mine?.eta_minutes ?? null };
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

/** True when a table ready in `minutes` (from the server's now) is after closing. No closing time: false. */
export function runsPastClosing(
  serverNow: string,
  minutes: number | null,
  closesAt: string | null,
): boolean {
  if (minutes === null || closesAt === null) return false;
  const now = Date.parse(serverNow);
  const close = Date.parse(closesAt);
  if (!Number.isFinite(now) || !Number.isFinite(close)) return false;
  return now + minutes * 60_000 > close;
}

/** The estimate of waiting position `position` in a poll's estimates, as minutes (null: ask the staff). */
export function minutesAt(
  estimates: readonly EntryEstimate[],
  position: number | null,
): number | null {
  if (position === null) return null;
  return estimates.find((e) => e.position === position)?.eta_minutes ?? null;
}

// ---------------------------------------------------------------- join form

export type JoinField = "name" | "party" | "phone" | "area_id";
export type JoinErrors = Partial<Record<JoinField, string>>;

const FIELD_ORDER: readonly JoinField[] = ["name", "party", "phone", "area_id"];
const fieldMessages = queueCopy.join.fieldErrors;

export type JoinValues = {
  name: string;
  party: number;
  phone: string;
  areaId: string | null;
};

export type JoinValidation =
  | {
      ok: true;
      input: { name: string; party: number; phone: string | null; area_id: string | null };
    }
  | { ok: false; errors: JoinErrors };

/** Same rules as the server action (`queueJoinInputSchema`) plus the restaurant's `max_party`. */
export function validateJoin(values: JoinValues, maxParty: number): JoinValidation {
  const errors: JoinErrors = {};
  const name = values.name.trim();
  if (name === "" || name.length > QUEUE_NAME_MAX) errors.name = fieldMessages.name;
  if (!Number.isInteger(values.party) || values.party < 1 || values.party > maxParty) {
    errors.party = fieldMessages.party;
  }
  const phone = values.phone.trim();
  const parsed = queueJoinInputSchema.safeParse({
    name: values.name,
    party: values.party,
    phone: phone === "" ? null : phone,
    area_id: values.areaId,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "name" || key === "party" || key === "phone" || key === "area_id") {
        errors[key] ??= fieldMessages[key];
      }
    }
  }
  if (Object.keys(errors).length > 0 || !parsed.success) return { ok: false, errors };
  return {
    ok: true,
    input: {
      name: parsed.data.name,
      party: parsed.data.party,
      phone: parsed.data.phone ?? null,
      area_id: parsed.data.area_id ?? null,
    },
  };
}

export function firstInvalidField(errors: JoinErrors): JoinField | null {
  return FIELD_ORDER.find((f) => errors[f]) ?? null;
}

export type JoinErrorView = {
  message: string;
  /** The field to mark and focus, or null for a message about the whole form. */
  field: JoinField | null;
};

/**
 * A refusal from `joinQueue` as the form shows it. `queue_closed` (hours or not accepting), `queue_full` and
 * `limit_reached` carry their precise text already; a phone refusal and an invalid field point at the field.
 */
export function describeJoinError(error: QueueActionError): JoinErrorView {
  if (error.code === "invalid_input") {
    const field = FIELD_ORDER.find((f) => f === error.detail) ?? null;
    return { field, message: field ? fieldMessages[field] : error.message };
  }
  if (error.code === "limit_reached" && error.detail === "phone") {
    return { field: "phone", message: error.message };
  }
  return { field: null, message: error.message };
}

// ---------------------------------------------------------------- entrance screen

export type ScreenCalled = { name: string; party: number; table: string | null };
export type ScreenNext = { name: string; party: number; position: number; minutes: number | null };

/**
 * The two lists of the TV: called groups, and at most `limit` waiting groups in queue order with the estimate of
 * each (by `queue_position`). The names are already cut to their first word by the database.
 */
export function screenLists(
  rows: readonly QueueScreenRow[],
  estimates: readonly EntryEstimate[],
  limit = 5,
): { called: ScreenCalled[]; next: ScreenNext[] } {
  const called = rows
    .filter((r) => r.kind === "called")
    .map((r) => ({ name: r.first_name, party: r.party, table: r.table_label }));
  const next = rows
    .filter((r) => r.kind === "waiting" && r.queue_position !== null)
    .sort((a, b) => (a.queue_position ?? 0) - (b.queue_position ?? 0))
    .slice(0, limit)
    .map((r) => ({
      name: r.first_name,
      party: r.party,
      position: r.queue_position ?? 0,
      minutes: minutesAt(estimates, r.queue_position),
    }));
  return { called, next };
}

// ---------------------------------------------------------------- live page

export type LiveKind = "waiting" | "called" | "final";

/** Which block of the live page a status shows. */
export function liveKind(status: string): LiveKind {
  if (status === "waiting") return "waiting";
  if (status === "called") return "called";
  return "final";
}

/** "19:30" in the restaurant's time zone. */
export function formatClock(iso: string, timeZone: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(ms));
  } catch {
    return "";
  }
}
