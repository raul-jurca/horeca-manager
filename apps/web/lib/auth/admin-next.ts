import { isAdminReturnPath } from "@/lib/domain/admin-area";
import { normalizeNext } from "./safe-next";

/** Where an admin goes when no usable `next` is given. */
export const ADMIN_HOME = "/admin";

/**
 * Sanitise a post-login / post-reauth `next`: a safe same-origin path (`normalizeNext`) that is also
 * inside /admin and is not the login or reauth page itself. Returns null otherwise.
 */
export function safeAdminNext(value: unknown): string | null {
  const next = normalizeNext(value);
  return next !== null && isAdminReturnPath(next) ? next : null;
}
