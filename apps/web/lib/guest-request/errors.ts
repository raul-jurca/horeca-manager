import type { GuestRequestKind, RateLimitedError } from "@repo/shared";
import { guestRequestCopy } from "@/lib/copy/guest-request";

/** The codes a guest may see. The database ones are the message of `private.gr_raise` and the existing tenant and plan errors. */
export type GuestRequestErrorCode =
  | "invalid_input"
  | "not_found"
  | "closed"
  | "no_open_order"
  | "not_cancellable"
  | "limit_reached"
  | "tenant_deactivated"
  | "feature_not_in_plan"
  | "internal"
  | RateLimitedError["code"];

export type GuestRequestActionError = {
  code: GuestRequestErrorCode;
  /** Human text, safe to show. */
  message: string;
  /** Only for `RATE_LIMITED`. */
  retryAfterSeconds?: number;
};

export type GuestRequestActionResult<T> =
  { ok: true; data: T } | { ok: false; error: GuestRequestActionError };

/** What `createGuestRequest` answers. Never the secret: it goes into the httpOnly cookie. */
export type GuestRequestCreated = {
  request_id: string;
  kind: GuestRequestKind;
  status: "open" | "taken";
  /** This device holds the secret of the request (it can cancel while it is open). */
  mine: boolean;
};

type DbError = { message?: string | null; code?: string | null };

const DB_CODES = new Set<string>([
  "invalid_input",
  "not_found",
  "closed",
  "no_open_order",
  "not_cancellable",
  "limit_reached",
  "tenant_deactivated",
  "feature_not_in_plan",
]);

export function guestRequestError(code: GuestRequestErrorCode): GuestRequestActionError {
  return { code, message: guestRequestCopy.errors[code] };
}

/**
 * A PostgREST error of `guest_request_create` or `_cancel`. The stable `message` is the name (`private.gr_raise`,
 * `qu_raise`, `plan_raise`); anything else is `internal`, without passing database text on.
 */
export function mapGuestRequestError(err: DbError | null | undefined): GuestRequestActionError {
  const message = err?.message ?? "";
  return DB_CODES.has(message)
    ? guestRequestError(message as GuestRequestErrorCode)
    : guestRequestError("internal");
}

/** A refusal of `takeRateLimits`: the limit (spec 007 AC 11, text from AC 14), or `internal` when the limiter could not decide. */
export function guestRequestRefusal(outcome: {
  error: RateLimitedError | "unavailable";
}): GuestRequestActionError {
  if (outcome.error === "unavailable") return guestRequestError("internal");
  const { retryAfterSeconds } = outcome.error;
  return { code: "RATE_LIMITED", message: guestRequestCopy.errors.RATE_LIMITED, retryAfterSeconds };
}
