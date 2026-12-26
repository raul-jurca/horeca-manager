"use client";

import { useActionState, useMemo, useState } from "react";
import { DISPLAY_NAME_MAX, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@repo/shared";
import { acceptInvite } from "@/app/invite/[id]/actions";
import { Input, PendingButton } from "@/components/ui";
import { FormNotice, notice } from "@/components/manage/FormNotice";
import { DEFAULT_OWNER_NAME, INVITE_COPY, inviteErrorMessage } from "@/lib/copy/invite";
import type { InviteResult } from "@/lib/invite/errors";
import { isRateLimited, rateLimitedMessage } from "@/lib/rate-limit/result";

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
  const failure = useMemo(() => (failed ? notice("error", failureText(failed)) : null), [failed]);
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
      <FormNotice value={failure} okPrefix="" errorPrefix={INVITE_COPY.errorPrefix} />
      <PendingButton type="submit" size="block" pending={pending} pendingLabel={c.pending}>
        {c.submit}
      </PendingButton>
    </form>
  );
}

function failureText(failed: Extract<InviteResult, { ok: false }>): string {
  if (isRateLimited(failed)) return rateLimitedMessage(failed.error.retryAfterSeconds);
  return failed.detail ?? inviteErrorMessage(failed.error);
}
