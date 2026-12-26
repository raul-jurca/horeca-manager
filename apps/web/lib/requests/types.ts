import type { RequestsInbox, TenantMoneyFormat, TenantRole } from "@repo/shared";
import type { CallingTable } from "@/lib/domain/requests/inbox";

/** Codes the client may see: the database's (GR004, GR007, POS01, POS02, POS09, POS10, 42501, 22023), the plan guard, `internal`. */
export type RequestsActionErrorCode =
  | "forbidden"
  | "invalid_input"
  | "stale_version"
  | "invalid_transition"
  | "not_found"
  | "already_taken"
  | "invalid_assignee"
  | "order_not_open"
  | "feature_not_in_plan"
  | "internal";

export type RequestsActionError = {
  code: RequestsActionErrorCode;
  /** Human text, safe to show. */
  message: string;
  /** `already_taken`: the taker's display name. */
  detail?: string;
};

/** Server Action result: expected failures are values, not exceptions. */
export type RequestsActionResult<T> =
  { ok: true; data: T } | { ok: false; error: RequestsActionError };

/** What the screen shows and reloads: the inbox document plus who is looking and where. */
export type RequestsSnapshot = {
  tenantId: string;
  userId: string;
  role: TenantRole;
  timezone: string;
  format: TenantMoneyFormat;
  inbox: RequestsInbox;
};

/** The count and the "Calling" tables, for the nav badge and the table map. */
export type RequestsSummary = {
  /** Open items: the nav badge. */
  open: number;
  /** Tables to mark "Calling" on the map, each with the time its marker goes out. */
  calling: CallingTable[];
  /** The database clock, for the client's offset. */
  serverTime: string;
};
