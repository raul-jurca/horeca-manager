"use client";

import { WRONG_CREDENTIALS_MESSAGE } from "@/lib/copy/account";
import Link from "next/link";
import { useActionState, useState } from "react";
import { DEMO_ROLES } from "@repo/shared";
import type { SignInError, SignInResult } from "@/lib/auth/types";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { isRateLimited, rateLimitedMessage } from "@/lib/rate-limit/result";
import { Button, Input, Notice, PendingButton } from "@/components/ui";
import { demoSignIn, signIn } from "@/app/r/[tenant]/login/actions";

type Props = {
  tenantSlug: string;
  tenantName: string;
  /** Raw `?next=` value; the server action sanitises it. */
  next?: string;
  demo: boolean;
  /** The demo's guest table (spec 008 AC 31): the label and the guest page address, or null. */
  demoGuest?: { label: string; href: string } | null;
  /** URL of this restaurant's forgot-password page (the server builds it for the path or subdomain form). */
  forgotHref: string;
};

function messageFor(error: SignInError, tenantName: string): string {
  switch (error) {
    case "invalid_input":
      return "Enter a valid email and password.";
    case "invalid_credentials":
      return WRONG_CREDENTIALS_MESSAGE;
    case "access_off":
      return `Your access to ${tenantName} is off.`;
    case "tenant_deactivated":
      return `${tenantName} is deactivated on this platform. Contact the platform administrator.`;
    case "not_a_member":
      return `This account is not staff at ${tenantName}.`;
    case "demo_disabled":
      return "One-click demo logins are only available on the demo restaurant.";
    case "unavailable":
      return "Sign-in is temporarily unavailable. Please try again.";
  }
}

export function LoginForm({ tenantSlug, tenantName, next, demo, demoGuest, forgotHref }: Props) {
  const [state, formAction, pending] = useActionState<SignInResult | null, FormData>(signIn, null);
  const [demoState, demoAction, demoPending] = useActionState<SignInResult | null, FormData>(
    demoSignIn,
    null,
  );
  // Controlled so a failed attempt (React resets the form) keeps the email.
  const [email, setEmail] = useState("");
  const failure = (pending ? null : state) ?? (demoPending ? null : demoState);
  const message = !failure
    ? null
    : isRateLimited(failure)
      ? rateLimitedMessage(failure.error.retryAfterSeconds)
      : messageFor(failure.error, tenantName);
  const busy = pending || demoPending;

  return (
    <div className="space-y-6">
      {message ? (
        <Notice tone="danger" label={ACCOUNT_COPY.errorPrefix}>
          {" "}
          {message}
        </Notice>
      ) : null}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="tenant" value={tenantSlug} />
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <Input
          id="email"
          name="email"
          type="email"
          label="Email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <Input
          id="password"
          name="password"
          type="password"
          label="Password"
          autoComplete="current-password"
          required
        />
        <PendingButton
          type="submit"
          size="block"
          disabled={busy}
          pending={pending}
          pendingLabel="Signing in…"
        >
          Sign in
        </PendingButton>
        <p className="text-center">
          <Link
            href={forgotHref}
            className="inline-flex min-h-11 items-center rounded-md px-2 text-body font-medium text-brand-ink underline focus-ring"
          >
            {ACCOUNT_COPY.links.forgotPassword}
          </Link>
        </p>
      </form>

      {demo ? (
        <section aria-labelledby="demo-heading" className="space-y-3">
          <h2
            id="demo-heading"
            className="flex items-center gap-3 text-body-sm font-normal text-ink-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line"
          >
            Demo accounts
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {DEMO_ROLES.map((role) => (
              <form key={role} action={demoAction}>
                <input type="hidden" name="tenant" value={tenantSlug} />
                <input type="hidden" name="role" value={role} />
                <Button type="submit" variant="outline" className="w-full" disabled={busy}>
                  Log in as {role}
                </Button>
              </form>
            ))}
          </div>
          {demoGuest ? (
            <p className="text-center">
              <a
                href={demoGuest.href}
                target="_blank"
                rel="noopener"
                className="focus-ring inline-flex min-h-11 items-center rounded-md px-2 text-body font-medium text-brand-ink underline"
              >
                {`Try it as a guest at table ${demoGuest.label}`}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
