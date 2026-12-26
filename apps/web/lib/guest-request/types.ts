import type { GuestRequestKind, RateLimitedError } from "@repo/shared";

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
