"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { requestPasswordReset } from "@/app/auth/actions";
import type { AccountResult } from "@/lib/account/types";
import { ACCOUNT_COPY, accountErrorMessage } from "@/lib/copy/account";
import { AlertIcon, Button, CheckIcon, Input } from "@/components/ui";

/**
 * Asks for a reset email (spec 010 AC 5). Whatever the account, a valid email gets the same answer.
 * `tenant` is the slug of the restaurant login the user came from (none on the admin and platform pages);
 * `backHref` goes back to that login.
 */
export function ForgotPasswordForm({ tenant, backHref }: { tenant?: string; backHref: string }) {
  const [state, action, pending] = useActionState<AccountResult | null, FormData>(
    requestPasswordReset,
    null,
  );
  // Controlled so a refused submit (React resets the form) keeps what was typed.
  const [email, setEmail] = useState("");
  const copy = ACCOUNT_COPY.forgot;
  return (
    <div className="space-y-5">
      <p className="text-body text-ink-muted">{copy.body}</p>
      <form action={action} className="space-y-4">
        {tenant ? <input type="hidden" name="tenant" value={tenant} /> : null}
        <Input
          id="forgot-email"
          name="email"
          type="email"
          label={copy.emailLabel}
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <div role="status" aria-live="polite" className="empty:hidden">
          {!pending && state?.ok ? (
            <p className="flex items-start gap-2 rounded-field border border-success bg-success-soft p-3 text-body font-medium text-success-ink">
              <CheckIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{copy.neutral}</span>
            </p>
          ) : null}
          {!pending && state && !state.ok ? (
            <p className="flex items-start gap-2 rounded-field border border-danger bg-danger-soft p-3 text-body font-medium text-danger-ink">
              <AlertIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>
                <span className="font-semibold">{ACCOUNT_COPY.errorPrefix}</span>{" "}
                {accountErrorMessage(state.error)}
              </span>
            </p>
          ) : null}
        </div>
        <Button type="submit" size="block" loading={pending}>
          {pending ? copy.pending : copy.submit}
        </Button>
      </form>
      <p>
        <Link
          href={backHref}
          className="inline-flex min-h-11 items-center rounded-md text-body font-medium text-brand-ink underline focus-ring"
        >
          {copy.back}
        </Link>
      </p>
    </div>
  );
}
