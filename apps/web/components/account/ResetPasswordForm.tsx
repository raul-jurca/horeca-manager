"use client";

import { useActionState } from "react";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@repo/shared";
import { resetPassword } from "@/app/auth/actions";
import type { AccountResult, ResetDestination } from "@/lib/account/types";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { buttonClasses, Input, PendingButton } from "@/components/ui";
import { ResultNotice } from "./ResultNotice";

/**
 * New password from the emailed link (spec 010 AC 6). One restaurant or the admin area redirects from the
 * server; with several restaurants the action returns them and this shows the chooser.
 */
export function ResetPasswordForm() {
  const [state, action, pending] = useActionState<AccountResult<ResetDestination> | null, FormData>(
    resetPassword,
    null,
  );
  const copy = ACCOUNT_COPY.reset;

  if (state?.ok && state.data.kind === "tenants") {
    return (
      <section aria-labelledby="chooser-heading" className="space-y-4">
        <h2 id="chooser-heading" className="text-heading font-semibold text-ink">
          {copy.chooserTitle}
        </h2>
        <p className="text-body text-ink-muted">{copy.chooserBody}</p>
        <ul className="space-y-2">
          {state.data.tenants.map((t) => (
            <li key={t.href}>
              <a href={t.href} className={buttonClasses({ variant: "outline", size: "block" })}>
                {t.name}
              </a>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <Input
        id="reset-new-password"
        name="new_password"
        type="password"
        label={copy.newLabel}
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        required
      />
      <Input
        id="reset-confirm-password"
        name="confirm_password"
        type="password"
        label={copy.confirmLabel}
        autoComplete="new-password"
        required
      />
      <ResultNotice outcome={pending ? null : state} successText="" />
      <PendingButton type="submit" size="block" pending={pending} pendingLabel={copy.pending}>
        {copy.submit}
      </PendingButton>
    </form>
  );
}
