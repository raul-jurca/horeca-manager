"use client";

import { useActionState, useState } from "react";
import { DISPLAY_NAME_MAX, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@repo/shared";
import { acceptInvite } from "@/app/invite/[id]/actions";
import { AlertIcon, Button, Input } from "@/components/ui";
import { DEFAULT_OWNER_NAME, INVITE_COPY, inviteErrorMessage } from "@/lib/copy/invite";
import type { InviteResult } from "@/lib/invite/errors";

/**
 * Accept form of `/invite/<id>` (spec 010 AC 10). Someone without a password also sets a password (typed twice, AC 3
 * rules); an existing user only confirms the display name. On success the server redirects, so this only
 * ever shows an error, in a live region that is always in the page.
 */
export function AcceptInviteForm({
  inviteId,
  restaurant,
  email,
  needsPassword,
}: {
  inviteId: string;
  restaurant: string;
  email: string;
  needsPassword: boolean;
}) {
  const [state, action, pending] = useActionState<InviteResult | null, FormData>(
    acceptInvite,
    null,
  );
  const c = INVITE_COPY.accept;
  // Controlled: React resets uncontrolled fields after a form action, which would wipe a typed
  // password and name on every refused attempt.
  const [name, setName] = useState(DEFAULT_OWNER_NAME);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const failed = !pending && state && !state.ok ? state : null;
  return (
    <form action={action} className="space-y-4">
      <p className="text-body text-ink-muted">{c.body(restaurant)}</p>
      <p className="text-body-sm font-medium text-ink">{c.signedInAs(email)}</p>
      <input type="hidden" name="invite_id" value={inviteId} />
      {needsPassword ? (
        <>
          <p className="text-body text-ink-muted">{c.newPasswordIntro}</p>
          <Input
            id="invite-new-password"
            name="new_password"
            type="password"
            label={c.newPasswordLabel}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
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
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </>
      ) : null}
      <Input
        id="invite-display-name"
        name="display_name"
        label={c.nameLabel}
        value={name}
        onChange={(e) => setName(e.target.value)}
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
