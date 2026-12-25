import { ADMIN_ERROR_CODES } from "@repo/shared";
import type { AdminActionError } from "@/lib/auth/admin-types";

/** A database error code (SQLSTATE) from an `admin_*` function -> the action error code. */
export function mapAdminRpcError(code: string | undefined): AdminActionError {
  switch (code) {
    case ADMIN_ERROR_CODES.forbidden:
      return "forbidden";
    case ADMIN_ERROR_CODES.invalid_input:
      return "invalid_input";
    case ADMIN_ERROR_CODES.not_found:
      return "not_found";
    case ADMIN_ERROR_CODES.open_orders:
      return "open_orders";
    case ADMIN_ERROR_CODES.slug_reserved:
      return "slug_reserved";
    case ADMIN_ERROR_CODES.slug_taken:
      return "slug_taken";
    case ADMIN_ERROR_CODES.tenant_not_empty:
    case "23503": // a foreign key the function did not foresee: the restaurant is not empty
      return "tenant_not_empty";
    case ADMIN_ERROR_CODES.invite_exists:
      return "invite_exists";
    case ADMIN_ERROR_CODES.invite_not_open:
      return "invite_not_open";
    default:
      return "unavailable";
  }
}
