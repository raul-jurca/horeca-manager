import type { RateLimitedError } from "@repo/shared";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY, adminErrorMessage } from "@/lib/copy/admin";
import { rateLimitedMessage } from "@/lib/rate-limit/result";
import { Notice } from "@/components/ui";

/**
 * An action error as a danger `Notice` (an alert with an icon and the "Error:" word, never colour alone). `next` is
 * where the follow-up link comes back to.
 */
export function AdminError({
  error,
  next,
}: {
  error: AdminActionError | RateLimitedError;
  next?: string;
}) {
  const query = next ? `?next=${encodeURIComponent(next)}` : "";
  if (typeof error === "object") {
    return (
      <Notice tone="danger" label={ADMIN_COPY.errorPrefix}>
        {" "}
        {rateLimitedMessage(error.retryAfterSeconds)}
      </Notice>
    );
  }
  return (
    <Notice tone="danger" label={ADMIN_COPY.errorPrefix}>
      {" "}
      {adminErrorMessage(error)}
      {error === "reauth_required" ? (
        <>
          {" "}
          <a className="underline focus-ring" href={`/admin/reauth${query}`}>
            {ADMIN_COPY.actions.confirmPassword}
          </a>
        </>
      ) : null}
      {error === "signed_out" ? (
        <>
          {" "}
          <a className="underline focus-ring" href={`/admin/login${query}`}>
            {ADMIN_COPY.actions.signInAgain}
          </a>
        </>
      ) : null}
    </Notice>
  );
}
