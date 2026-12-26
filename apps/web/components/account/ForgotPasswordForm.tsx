"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { requestPasswordReset } from "@/app/auth/actions";
import type { AccountResult } from "@/lib/account/types";
import type { RateLimitedResult } from "@/lib/rate-limit/result";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { Input, PendingButton } from "@/components/ui";
import { ResultNotice } from "./ResultNotice";

/**
 * Asks for a reset email (spec 010 AC 5). Whatever the account, a valid email gets the same answer.
 * `tenant` is the slug of the restaurant login the user came from (none on the admin and platform pages);
 * `backHref` goes back to that login.
 */
export function ForgotPasswordForm({ tenant, backHref }: { tenant?: string; backHref: string }) {
  const [state, action, pending] = useActionState<
    AccountResult | RateLimitedResult | null,
    FormData
  >(requestPasswordReset, null);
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
        <ResultNotice outcome={pending ? null : state} successText={copy.neutral} />
        <PendingButton type="submit" size="block" pending={pending} pendingLabel={copy.pending}>
          {copy.submit}
        </PendingButton>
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
