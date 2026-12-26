"use client";

import { useActionState } from "react";
import { DISPLAY_NAME_MAX } from "@repo/shared";
import { updateDisplayName } from "@/app/r/[tenant]/account/actions";
import type { AccountResult } from "@/lib/account/types";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { Input, PendingButton } from "@/components/ui";
import { ResultNotice } from "./ResultNotice";

/**
 * Display name for this restaurant (spec 010 AC 2). For a demo-only account it is disabled with the note
 * "Demo accounts share one profile"; the server refuses the change anyway.
 */
export function DisplayNameForm({
  tenantSlug,
  initialName,
  locked,
}: {
  tenantSlug: string;
  initialName: string;
  locked: boolean;
}) {
  const [state, action, pending] = useActionState<AccountResult<{ name: string }> | null, FormData>(
    updateDisplayName,
    null,
  );
  const copy = ACCOUNT_COPY.profile;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="tenant" value={tenantSlug} />
      <Input
        id="display-name"
        name="name"
        label={copy.nameLabel}
        // Re-keyed on the saved value so the field shows what the server stored (it trims).
        key={state?.ok ? state.data.name : initialName}
        defaultValue={state?.ok ? state.data.name : initialName}
        maxLength={DISPLAY_NAME_MAX}
        autoComplete="nickname"
        disabled={locked}
        required={!locked}
        hint={locked ? copy.nameLockedNote : copy.nameHint}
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
