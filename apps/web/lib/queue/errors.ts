import { PLAN_ERROR_CODES, QUEUE_ERROR_CODES, featureSchema, lowestPlanFor } from "@repo/shared";
import { PLAN_COPY } from "@/lib/copy/plans";
import { queueCopy } from "@/lib/copy/queue";
import type { QueueActionError, QueueActionErrorCode } from "./types";

type DbError = { message?: string | null; details?: string | null; code?: string | null };

const KNOWN = new Set<string>([
  ...Object.keys(QUEUE_ERROR_CODES),
  ...Object.keys(PLAN_ERROR_CODES),
]);

export function queueError(code: QueueActionErrorCode, detail?: string | null): QueueActionError {
  let message: string = queueCopy.errors[code] ?? queueCopy.errors.internal;
  if (code === "feature_not_in_plan") {
    const feature = featureSchema.safeParse(detail);
    if (feature.success) message = PLAN_COPY.actionLocked(lowestPlanFor(feature.data));
  }
  if (code === "table_occupied" && detail) message = queueCopy.staff.tableOccupied(detail);
  const group: Record<string, string> | undefined = Object.hasOwn(queueCopy.errorDetails, code)
    ? queueCopy.errorDetails[code]
    : undefined;
  const precise = detail && group && Object.hasOwn(group, detail) ? group[detail] : undefined;
  if (typeof precise === "string") message = precise;
  return detail ? { code, message, detail } : { code, message };
}

/**
 * Map a PostgREST error from a queue function. The stable `message` is the code (migration header 20270104000100).
 * Anything else becomes `internal` without leaking text. A plan code other than `feature_not_in_plan` cannot come
 * from these functions and is `internal` too.
 */
export function mapQueueError(err: DbError | null | undefined): QueueActionError {
  const message = err?.message ?? "";
  if (KNOWN.has(message) && message in queueCopy.errors) {
    return queueError(message as QueueActionErrorCode, err?.details);
  }
  return queueError("internal");
}
