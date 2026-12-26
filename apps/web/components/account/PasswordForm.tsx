"use client";

import { useActionState, useEffect, useRef } from "react";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@repo/shared";
import type { AccountResult } from "@/lib/account/types";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { Input, PendingButton } from "@/components/ui";
import { ResultNotice } from "./ResultNotice";

type Action = (prev: AccountResult | null, formData: FormData) => Promise<AccountResult>;

/**
 * Password change (spec 010 AC 3): the current password and the new one twice. The restaurant page and the
 * admin page pass their own action; `tenantSlug` is sent only by the restaurant page. For a demo-only
 * account the fields are disabled with the note "Demo accounts share one password".
 */
export function PasswordForm({
  action,
  tenantSlug,
  locked,
}: {
  action: Action;
  tenantSlug?: string;
  locked: boolean;
}) {
  const [state, formAction, pending] = useActionState<AccountResult | null, FormData>(action, null);
  const copy = ACCOUNT_COPY.password;
  const formRef = useRef<HTMLFormElement>(null);
  // Empty the three fields after a change, without remounting the live region that announces it.
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);
  return (
    <form ref={formRef} action={formAction} className="space-y-4">
      {tenantSlug ? <input type="hidden" name="tenant" value={tenantSlug} /> : null}
      {locked ? <p className="text-body text-ink-muted">{copy.lockedNote}</p> : null}
      <Input
        id="current-password"
        name="current_password"
        type="password"
        label={copy.currentLabel}
        autoComplete="current-password"
        disabled={locked}
        required={!locked}
      />
      <Input
        id="new-password"
        name="new_password"
        type="password"
        label={copy.newLabel}
        hint={copy.newHint}
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        disabled={locked}
        required={!locked}
      />
      <Input
        id="confirm-password"
        name="confirm_password"
        type="password"
        label={copy.confirmLabel}
        autoComplete="new-password"
        disabled={locked}
        required={!locked}
      />
      <ResultNotice outcome={pending ? null : state} successText={copy.saved} />
      {locked ? null : (
        <PendingButton type="submit" pending={pending} pendingLabel={copy.pending}>
          {copy.submit}
        </PendingButton>
      )}
    </form>
  );
}
