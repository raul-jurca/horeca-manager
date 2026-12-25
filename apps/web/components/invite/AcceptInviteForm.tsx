"use client";

import { useActionState } from "react";
import { DISPLAY_NAME_MAX, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@repo/shared";
import { acceptInvite } from "@/app/invite/[id]/actions";
import { AlertIcon, Button, Input } from "@/components/ui";
import { DEFAULT_OWNER_NAME, INVITE_COPY, inviteErrorMessage } from "@/lib/copy/invite";
import type { InviteResult } from "@/lib/invite/errors";

/**
 * Accept form of `/invite/<id>` (spec 010 AC 10). A new invitee also sets a password (typed twice, AC 3
 * rules); an existing user only confirms the display name. On success the server redirects, so this only
 * ever shows an error, in a live region that is always in the page.
 */
export function AcceptInviteForm({
  inviteId,
  restaurant,
  email,
  newInvitee,
}: {
  inviteId: string;
  restaurant: string;
  email: string;
  newInvitee: boolean;
}) {
  const [state, action, pending] = useActionState<InviteResult | null, FormData>(
    acceptInvite,
    null,
  );
  const c = INVITE_COPY.accept;
  const failed = !pending && state && !state.ok ? state : null;
  return (
    <form action={action} className="space-y-4">
      <p className="text-body text-ink-muted">{c.body(restaurant)}</p>
      <p className="text-body-sm font-medium text-ink">{c.signedInAs(email)}</p>
      <input type="hidden" name="invite_id" value={inviteId} />
      {newInvitee ? (
        <>
          <p className="text-body text-ink-muted">{c.newPasswordIntro}</p>
          <Input
            id="invite-new-password"
            name="new_password"
            type="password"
            label={c.newPasswordLabel}
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            required
          />
          <Input
            id="invite-confirm-password"
            name="confirm_password"
            type="password"
            label={c.confirmPasswordLabel}
            autoComplete="new-password"
            required
          />
        </>
      ) : null}
      <Input
        id="invite-display-name"
        name="display_name"
        label={c.nameLabel}
        defaultValue={DEFAULT_OWNER_NAME}
        maxLength={DISPLAY_NAME_MAX}
        autoComplete="nickname"
        hint={c.nameHint}
        required
      />
      <div role="status" aria-live="polite" className="empty:hidden">
        {failed ? (
          <p className="flex items-start gap-2 rounded-field border border-danger bg-danger-soft p-3 text-body font-medium text-danger-ink">
            <AlertIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>
              <span className="font-semibold">{INVITE_COPY.errorPrefix}</span>{" "}
              {failed.detail ?? inviteErrorMessage(failed.error)}
            </span>
          </p>
        ) : null}
      </div>
      <Button type="submit" size="block" loading={pending}>
        {pending ? c.pending : c.submit}
      </Button>
    </form>
  );
}
