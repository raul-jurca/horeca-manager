"use client";

import { useMemo } from "react";
import { FormNotice, notice } from "@/components/manage/FormNotice";
import type { AccountError } from "@/lib/account/types";
import { ACCOUNT_COPY, accountErrorMessage } from "@/lib/copy/account";
import { isRateLimited, rateLimitedMessage, type RateLimitedResult } from "@/lib/rate-limit/result";

type Outcome =
  { ok: true } | { ok: false; error: AccountError; detail?: string } | RateLimitedResult | null;

/**
 * The result line of an account form: the ui `Notice` through `FormNotice` (success is a polite status, an error an
 * alert, both with an icon and the "Done:" / "Error:" word). It is new for every result, so a screen reader announces
 * it and focus lands on it. Pass `null` while the form is pending.
 */
export function ResultNotice({ outcome, successText }: { outcome: Outcome; successText: string }) {
  const value = useMemo(
    () =>
      outcome
        ? notice(outcome.ok ? "ok" : "error", outcome.ok ? successText : failureText(outcome))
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

function failureText(outcome: Exclude<Outcome, null | { ok: true }>): string {
  if (isRateLimited(outcome)) return rateLimitedMessage(outcome.error.retryAfterSeconds);
  return outcome.detail ?? accountErrorMessage(outcome.error);
}
