/**
 * Does this session come from a one-time email link (recovery now; invite and sign-in link in 010b)?
 *
 * Auth records how a session was started in the access token's `amr` claim. A link verified with
 * `verifyOtp` is `otp`; a password sign-in is `password`. The reset page only accepts the former, and
 * only while it is fresh, so a long-lived password session cannot use it to skip the current password.
 * This mirrors Auth's own rule: with `require_current_password` on, only such sessions may call
 * `updateUser({ password })` without the current password.
 */
export const RECOVERY_MAX_AGE_SECONDS = 60 * 60;

type Amr = readonly { method?: unknown; timestamp?: unknown }[] | undefined | null;

export function isRecentOtpSession(amr: unknown, nowSeconds: number): boolean {
  if (!Array.isArray(amr)) return false;
  return (amr as NonNullable<Amr>).some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const { method, timestamp } = entry;
    return (
      (method === "otp" || method === "recovery") &&
      typeof timestamp === "number" &&
      timestamp <= nowSeconds + 60 &&
      nowSeconds - timestamp <= RECOVERY_MAX_AGE_SECONDS
    );
  });
}
