import type {
  PlanErrorCode,
  QueueArea,
  QueueErrorCode,
  QueueLive,
  QueueScreenRow,
  QueueStaffRow,
  QueueStatusResult,
  RateLimitedError,
  TenantRole,
} from "@repo/shared";
import type { EntryEstimate, QueueEtaInputs } from "@/lib/domain/queue/eta";

/** Codes a client may see: the database codes (QU001-QU009, 42501, 22023), the plan guard, and `internal`. */
export type QueueActionErrorCode =
  | QueueErrorCode
  | Extract<PlanErrorCode, "feature_not_in_plan">
  | "internal"
  | RateLimitedError["code"];

export type QueueActionError = {
  code: QueueActionErrorCode;
  /** Human text, safe to show. */
  message: string;
  /** The database's machine-readable reason: the field, the table label, the closed reason, ... */
  detail?: string;
  /** Only for `RATE_LIMITED` (spec 007 AC 11): the seconds until the limit's window ends. */
  retryAfterSeconds?: number;
};

/** Server Action result: expected failures are values, not exceptions. */
export type QueueActionResult<T> = { ok: true; data: T } | { ok: false; error: QueueActionError };

/**
 * The first server render of the card and the join page. `inputs` is what the browser polls again
 * (`queue_eta_inputs`); `estimates` are the server's numbers for the same instant, by waiting position.
 */
export type PublicQueueSnapshot = {
  status: QueueStatusResult;
  areas: QueueArea[];
  inputs: QueueEtaInputs;
  estimates: EntryEstimate[];
};

/** The live page: the guest's entry and, while waiting, its estimate (null: ask the staff). */
export type PublicQueueLive = {
  live: QueueLive;
  inputs: QueueEtaInputs | null;
  estimate: EntryEstimate | null;
};

/** The entrance screen: the rows of `queue_screen`, and one estimate per waiting row (by `queue_position`). */
export type PublicQueueScreen = {
  rows: QueueScreenRow[];
  inputs: QueueEtaInputs;
  estimates: EntryEstimate[];
};

export type StaffQueueEntry = QueueStaffRow & {
  /** Minutes (a multiple of 5) for a waiting entry; null for a called one, or when no table can fit it. */
  eta_minutes: number | null;
};

export type StaffQueueSnapshot = {
  tenantId: string;
  /** The caller's role: the settings form is for owner and manager; a host's Seat opens no order. */
  role: TenantRole;
  /** The restaurant's time zone, for "Called 19:42". */
  timezone: string;
  serverNow: string;
  /** What the estimates came from; the walk-in preview adds one hypothetical entry to it. */
  etaInputs: QueueEtaInputs;
  entries: StaffQueueEntry[];
  /** Groups and people waiting or called. */
  groups: number;
  people: number;
  /** The estimate of the next waiting group (null: nobody waits, or no table fits it). */
  nextWaitMinutes: number | null;
};

/** What a staff writer returns to the browser. Never the notification ids. */
export type QueueWriteData = { id: string; status: QueueLive["status"]; table_id: string | null };
/** Seat: the table to open on the map. */
export type QueueSeatData = { id: string; status: QueueLive["status"]; table_id: string };
/** A walk-in: the private tracking link for the QR (the UI renders it). The token is returned once. */
export type QueueWalkInData = { id: string; link: string | null };
