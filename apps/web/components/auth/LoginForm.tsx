"use client";

import { useActionState, useState } from "react";
import type { SignInError, SignInResult } from "@/lib/auth/types";
import { demoSignIn, signIn } from "@/app/r/[tenant]/login/actions";

type Props = {
  tenantSlug: string;
  tenantName: string;
  /** Raw `?next=` value; the server action sanitises it. */
  next?: string;
  demo: boolean;
};

function messageFor(error: SignInError, tenantName: string): string {
  switch (error) {
    case "invalid_input":
      return "Enter a valid email and password.";
    case "invalid_credentials":
      return "Incorrect email or password.";
    case "not_a_member":
      return `This account is not staff at ${tenantName}.`;
    case "demo_disabled":
      return "Demo logins are turned off.";
    case "demo_unavailable":
      return "Demo accounts are not available right now. Please try again later.";
    case "unavailable":
      return "Sign-in is temporarily unavailable. Please try again.";
  }
}

const inputClass =
  "min-h-11 w-full rounded-lg border border-neutral-400 bg-white px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";
const buttonClass =
  "flex min-h-11 w-full items-center justify-center rounded-lg px-5 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-60";

export function LoginForm({ tenantSlug, tenantName, next, demo }: Props) {
  const [state, formAction, pending] = useActionState<SignInResult | null, FormData>(signIn, null);
  const [demoState, demoAction, demoPending] = useActionState<SignInResult | null, FormData>(
    demoSignIn,
    null,
  );
  // Controlled so a failed attempt (React resets the form) keeps the email.
  const [email, setEmail] = useState("");
  const error = (pending ? null : state?.error) ?? (demoPending ? null : demoState?.error);
  const busy = pending || demoPending;

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-900">
          <span aria-hidden="true">⚠ </span>
          {messageFor(error, tenantName)}
        </p>
      ) : null}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="tenant" value={tenantSlug} />
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <div className="space-y-1">
          <label htmlFor="email" className="block text-sm font-medium">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className={inputClass}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="password" className="block text-sm font-medium">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className={inputClass}
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className={`${buttonClass} bg-neutral-900 text-white`}
        >
          {pending ? "Signing in…" : "Sign in"}
        </button>
      </form>

      {demo ? (
        <section
          aria-labelledby="demo-heading"
          className="space-y-3 border-t border-neutral-200 pt-6"
        >
          <h2 id="demo-heading" className="text-sm font-medium text-neutral-700">
            Demo accounts
          </h2>
          {(["manager", "waiter"] as const).map((role) => (
            <form key={role} action={demoAction}>
              <input type="hidden" name="tenant" value={tenantSlug} />
              <input type="hidden" name="role" value={role} />
              <button
                type="submit"
                disabled={busy}
                className={`${buttonClass} border border-neutral-400 bg-white text-neutral-900`}
              >
                Log in as {role}
              </button>
            </form>
          ))}
        </section>
      ) : null}
    </div>
  );
}
