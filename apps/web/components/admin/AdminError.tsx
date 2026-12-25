import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY, adminErrorMessage } from "@/lib/copy/admin";
import { AlertIcon } from "@/components/ui";

/**
 * An action error as text with an icon and an "Error:" prefix (never colour alone), announced when it
 * appears. `next` is where the follow-up link comes back to.
 */
export function AdminError({ error, next }: { error: AdminActionError; next?: string }) {
  const query = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-field border border-danger bg-danger-soft p-3 text-body font-medium text-danger-ink"
    >
      <AlertIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>
        <span className="font-semibold">{ADMIN_COPY.errorPrefix}</span> {adminErrorMessage(error)}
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
      </span>
    </p>
  );
}
