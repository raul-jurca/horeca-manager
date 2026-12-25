import {
  EXCLUSION_VIOLATION_SQLSTATE,
  PLAN_ERROR_CODES,
  RESERVATION_ERROR_CODES,
  featureSchema,
  lowestPlanFor,
} from "@repo/shared";
import { PLAN_COPY } from "@/lib/copy/plans";
import { reservationsCopy } from "@/lib/copy/reservations";
import type { ReservationActionError, ReservationActionErrorCode } from "./types";

type DbError = { message?: string | null; details?: string | null; code?: string | null };

const KNOWN = new Set<string>([
  ...Object.keys(RESERVATION_ERROR_CODES),
  ...Object.keys(PLAN_ERROR_CODES),
]);

export function reservationError(
  code: ReservationActionErrorCode,
  detail?: string | null,
): ReservationActionError {
  let message: string =
    reservationsCopy.errors[code as keyof typeof reservationsCopy.errors] ??
    reservationsCopy.errors.internal;
  if (code === "feature_not_in_plan") {
    const feature = featureSchema.safeParse(detail);
    if (feature.success) message = PLAN_COPY.actionLocked(lowestPlanFor(feature.data));
  }
  if (code === "table_occupied" && detail) message = reservationsCopy.staff.tableOccupied(detail);
  return detail ? { code, message, detail } : { code, message };
}

/**
 * Map a PostgREST error from a reservation function. The stable `message` is the code (migration header).
 * A raw 23P01 (exclusion violation) is `slot_taken` too. Anything else becomes `internal` without leaking text.
 */
export function mapReservationError(err: DbError | null | undefined): ReservationActionError {
  if (err?.code === EXCLUSION_VIOLATION_SQLSTATE) return reservationError("slot_taken");
  const message = err?.message ?? "";
  if (KNOWN.has(message))
    return reservationError(message as ReservationActionErrorCode, err?.details);
  return reservationError("internal");
}
