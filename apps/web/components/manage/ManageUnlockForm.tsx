"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { manageUnlock, type ManageUnlockResult } from "@/app/r/[tenant]/manage/actions";
import { MANAGE_COPY } from "@/lib/copy/manage";
import { isRateLimited, rateLimitedMessage } from "@/lib/rate-limit/result";
import { buttonClasses, Card, Input, Notice, PendingButton } from "@/components/ui";

const PASSWORD_ID = "manage-password";

/**
 * The `/manage` password form (spec 006 AC 2, 5). The email is the signed-in account's (read from the
 * session by the page, shown in the label, never sent back); the action re-reads it on the server.
 * `demoPassword` is a string only on the demo restaurant (the server decides, Q-T).
 *
 * After a wrong password the field is cleared (React resets the form) and focused again. After
 * `too_many_attempts` the form is locked: the database refuses anyway, so the button says so by not working.
 */
export function ManageUnlockForm({
  tenant,
  email,
  demoPassword,
  next,
  backHref,
  signInHref,
}: {
  tenant: string;
  email: string;
  demoPassword: string | null;
  next: string | null;
  backHref: string;
  signInHref: string;
}) {
  const copy = MANAGE_COPY.unlock;
  const [state, formAction, pending] = useActionState<ManageUnlockResult | null, FormData>(
    manageUnlock,
    null,
  );
  const shown = state && !pending ? state : null;
  const limited = shown && isRateLimited(shown) ? shown : null;
  const error = shown && !isRateLimited(shown) ? shown.error : null;
  const message = limited
    ? rateLimitedMessage(limited.error.retryAfterSeconds)
    : error
      ? MANAGE_COPY.errors[error]
      : null;
  const locked = error === "too_many_attempts";

  // Put the cursor back in the field after a failed attempt (keyboard and screen-reader users). `state` is a
  // new object per result, so a repeated wrong password triggers this again.
  useEffect(() => {
    if (message && !locked) document.getElementById(PASSWORD_ID)?.focus();
  }, [message, state, locked]);

  return (
    <Card as="section" aria-labelledby="unlock-title" className="space-y-5 sm:px-8 sm:py-8">
      <div className="space-y-2">
        <h1 id="unlock-title" className="text-title font-semibold text-ink">
          {copy.title}
        </h1>
        <p className="text-body text-ink-muted">{copy.intro}</p>
      </div>
      <form action={formAction} className="space-y-4">
        <input type="hidden" name="tenant" value={tenant} />
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <Input
          id={PASSWORD_ID}
          name="password"
          type="password"
          label={copy.passwordLabel(email)}
          autoComplete="current-password"
          required
          autoFocus
          disabled={locked}
          error={message ? `${copy.errorPrefix} ${message}` : undefined}
        />
        {error === "signed_out" ? (
          <Link
            href={signInHref}
            className="inline-flex min-h-11 items-center underline focus-ring"
          >
            {copy.signIn}
          </Link>
        ) : null}
        {demoPassword ? (
          <Notice tone="info">
            {copy.demoNote} <code className="font-mono font-semibold">{demoPassword}</code>
          </Notice>
        ) : null}
        <PendingButton
          type="submit"
          size="block"
          pending={pending}
          pendingLabel={copy.pending}
          disabled={locked}
        >
          {copy.submit}
        </PendingButton>
      </form>
      <p className="text-body-sm text-ink-muted">{copy.sessionNote}</p>
      <Link href={backHref} className={buttonClasses({ variant: "ghost", size: "sm" })}>
        {copy.back}
      </Link>
    </Card>
  );
}
