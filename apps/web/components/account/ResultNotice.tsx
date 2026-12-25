"use client";

import { useMemo } from "react";
import { FormNotice, notice } from "@/components/manage/FormNotice";
import type { AccountError } from "@/lib/account/types";
import { ACCOUNT_COPY, accountErrorMessage } from "@/lib/copy/account";

type Outcome = { ok: true } | { ok: false; error: AccountError; detail?: string } | null;

/**
 * The result line of an account form: the ui `Notice` through `FormNotice` (success is a polite status, an error an
 * alert, both with an icon and the "Done:" / "Error:" word). It is new for every result, so a screen reader announces
 * it and focus lands on it. Pass `null` while the form is pending.
 */
export function ResultNotice({ outcome, successText }: { outcome: Outcome; successText: string }) {
  const value = useMemo(
    () =>
      outcome
        ? notice(
            outcome.ok ? "ok" : "error",
            outcome.ok ? successText : (outcome.detail ?? accountErrorMessage(outcome.error)),
          )
        : null,
    [outcome, successText],
  );
  return (
    <FormNotice
      value={value}
      okPrefix={ACCOUNT_COPY.successPrefix}
      errorPrefix={ACCOUNT_COPY.errorPrefix}
    />
  );
}
