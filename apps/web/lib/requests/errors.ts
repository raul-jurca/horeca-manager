import { featureSchema, lowestPlanFor } from "@repo/shared";
import { PLAN_COPY } from "@/lib/copy/plans";
import { requestsCopy } from "@/lib/copy/requests";
import type { RequestsActionError, RequestsActionErrorCode } from "./types";

const CODES: ReadonlySet<string> = new Set<RequestsActionErrorCode>([
  "forbidden",
  "invalid_input",
  "stale_version",
  "invalid_transition",
  "not_found",
  "already_taken",
  "invalid_assignee",
  "order_not_open",
  "feature_not_in_plan",
]);

export function requestsError(
  code: RequestsActionErrorCode,
  detail?: string | null,
): RequestsActionError {
  const text = requestsCopy.errors;
  let message: string;
  if (code === "already_taken") message = text.already_taken(detail || null);
  else if (code === "feature_not_in_plan") {
    // The database puts the feature key in `detail`: name the plan that unlocks it.
    const feature = featureSchema.safeParse(detail);
    message = feature.success ? PLAN_COPY.actionLocked(lowestPlanFor(feature.data)) : text[code];
  } else message = text[code];
  // `detail` is forwarded only where the screen uses it; no other database text reaches the client.
  const keep = code === "already_taken" || code === "feature_not_in_plan";
  return detail && keep ? { code, message, detail } : { code, message };
}

/**
 * Map a PostgREST error from a `requests_*` function. The stable `message` is the code name (`private.gr_raise`,
 * `private.pos_raise`, `private.pos_require_role`); anything else (network, permissions, unknown) becomes `internal`
 * without leaking the raw text.
 */
export function mapRequestsError(
  err: { message?: string | null; details?: string | null } | null | undefined,
): RequestsActionError {
  const message = err?.message ?? "";
  if (CODES.has(message)) return requestsError(message as RequestsActionErrorCode, err?.details);
  return requestsError("internal");
}
