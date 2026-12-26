"use client";

import { useActionState, useEffect, useSyncExternalStore } from "react";
import { THEMES, type Theme } from "@repo/shared";
import type { AccountResult } from "@/lib/account/types";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { readLocalTheme, subscribeLocalTheme, writeLocalTheme } from "@/lib/theme-local";
import { PendingButton, cn } from "@/components/ui";
import { ResultNotice } from "./ResultNotice";

type Action = (
  prev: AccountResult<{ theme: Theme; persisted: boolean }> | null,
  formData: FormData,
) => Promise<AccountResult<{ theme: Theme; persisted: boolean }>>;

/** Theme choice (spec 010 AC 4): System, Light or Dark as a radio group. Saved with the button. */
export function ThemeForm({
  action,
  tenantSlug,
  current,
  locked = false,
}: {
  action: Action;
  tenantSlug?: string;
  current: Theme;
  /** Demo account: nothing is saved on the server, the choice stays in this browser. */
  locked?: boolean;
}) {
  const [state, formAction, pending] = useActionState<
    AccountResult<{ theme: Theme; persisted: boolean }> | null,
    FormData
  >(action, null);
  const copy = ACCOUNT_COPY.theme;
  const stored = useSyncExternalStore(subscribeLocalTheme, readLocalTheme, () => null);
  // A demo account's choice is kept in this browser (lib/theme-local.ts), not on the server.
  useEffect(() => {
    if (state?.ok && !state.data.persisted) writeLocalTheme(state.data.theme);
  }, [state]);
  const selected = locked ? (stored ?? current) : state?.ok ? state.data.theme : current;
  return (
    <form action={formAction} className="space-y-4">
      {tenantSlug ? <input type="hidden" name="tenant" value={tenantSlug} /> : null}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-body-sm font-medium text-ink">{copy.legend}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {THEMES.map((theme) => (
            <label
              key={theme}
              className={cn(
                "flex min-h-14 cursor-pointer items-center gap-3 rounded-field border bg-surface px-4 py-2",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink",
                "has-[:checked]:border-brand has-[:checked]:bg-brand-soft",
                "border-line-strong",
              )}
            >
              <input
                type="radio"
                name="theme"
                value={theme}
                defaultChecked={theme === selected}
                key={`${theme}-${selected}`}
                className="size-5 accent-[var(--hm-brand)]"
              />
              <span>
                <span className="block text-body font-medium text-ink">
                  {copy.options[theme].label}
                </span>
                <span className="block text-body-sm text-ink-muted">
                  {copy.options[theme].hint}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {locked ? <p className="text-body-sm text-ink-muted">{copy.lockedNote}</p> : null}
      <ResultNotice outcome={pending ? null : state} successText={copy.saved} />
      <PendingButton type="submit" pending={pending} pendingLabel={copy.pending}>
        {copy.submit}
      </PendingButton>
    </form>
  );
}
