import type { AccountError } from "@/lib/account/types";
import { ACCOUNT_COPY, accountErrorMessage } from "@/lib/copy/account";
import { AlertIcon, CheckIcon } from "@/components/ui";

type Outcome = { ok: true } | { ok: false; error: AccountError; detail?: string } | null;

/**
 * Result line of a form. The live region is always in the page and only its content changes, so a screen
 * reader announces the result. Text, an icon and a prefix carry the meaning, not the colour.
 */
export function Notice({ outcome, successText }: { outcome: Outcome; successText: string }) {
  return (
    <div role="status" aria-live="polite" className="empty:hidden">
      {outcome?.ok ? (
        <p className="flex items-start gap-2 rounded-field border border-success bg-success-soft p-3 text-body font-medium text-success-ink">
          <CheckIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            <span className="font-semibold">{ACCOUNT_COPY.successPrefix}</span> {successText}
          </span>
        </p>
      ) : null}
      {outcome && !outcome.ok ? (
        <p className="flex items-start gap-2 rounded-field border border-danger bg-danger-soft p-3 text-body font-medium text-danger-ink">
          <AlertIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            <span className="font-semibold">{ACCOUNT_COPY.errorPrefix}</span>{" "}
            {outcome.detail ?? accountErrorMessage(outcome.error)}
          </span>
        </p>
      ) : null}
    </div>
  );
}
