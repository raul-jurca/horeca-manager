"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { adminSignIn } from "@/app/admin/actions";
import type { AdminFormResult } from "@/lib/auth/admin-types";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Input, PendingButton } from "@/components/ui";
import { AdminError } from "./AdminError";

/** Email and password sign-in for the platform admin. `next` is the raw value; the action sanitises it. */
export function AdminLoginForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState<AdminFormResult | null, FormData>(
    adminSignIn,
    null,
  );
  // Controlled so a failed attempt (React resets the form) keeps the email.
  const [email, setEmail] = useState("");
  const copy = ADMIN_COPY.login;

  return (
    <form action={formAction} className="space-y-4">
      {state && !pending ? <AdminError error={state.error} next={next} /> : null}
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Input
        id="email"
        name="email"
        type="email"
        label={copy.emailLabel}
        autoComplete="username"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
      />
      <Input
        id="password"
        name="password"
        type="password"
        label={copy.passwordLabel}
        autoComplete="current-password"
        required
      />
      <PendingButton type="submit" size="block" pending={pending} pendingLabel={copy.pending}>
        {copy.submit}
      </PendingButton>
      <p className="text-center">
        <Link
          href="/admin/forgot-password"
          className="inline-flex min-h-11 items-center rounded-md px-2 text-body font-medium text-brand-ink underline focus-ring"
        >
          {ACCOUNT_COPY.links.forgotPassword}
        </Link>
      </p>
    </form>
  );
}
