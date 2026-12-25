"use client";

import { useEffect, useRef } from "react";
import { AlertIcon, CheckIcon } from "@/components/ui";

export type FormNoticeValue = { tone: "ok" | "error"; text: string; id: number } | null;

let counter = 0;
/** A new notice; the `id` makes the same text announce and take focus again. */
export function notice(tone: "ok" | "error", text: string): FormNoticeValue {
  counter += 1;
  return { tone, text, id: counter };
}

/**
 * The result line of a form. The live region stays in the page and only its content changes, so a screen reader
 * announces it; the line also takes focus when it appears, so a keyboard user lands on the result. Text, an icon and a
 * prefix carry the meaning, not the colour.
 */
export function FormNotice({
  value,
  okPrefix,
  errorPrefix,
}: {
  value: FormNoticeValue;
  okPrefix: string;
  errorPrefix: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const id = value?.id;
  useEffect(() => {
    if (id !== undefined) ref.current?.focus();
  }, [id]);
  return (
    <div
      role={value?.tone === "error" ? "alert" : "status"}
      aria-live="polite"
      className="empty:hidden"
    >
      {value ? (
        <p
          ref={ref}
          tabIndex={-1}
          className={
            value.tone === "ok"
              ? "flex items-start gap-2 rounded-field border border-success bg-success-soft p-3 text-body font-medium text-success-ink focus-ring"
              : "flex items-start gap-2 rounded-field border border-danger bg-danger-soft p-3 text-body font-medium text-danger-ink focus-ring"
          }
        >
          {value.tone === "ok" ? (
            <CheckIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          ) : (
            <AlertIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          )}
          <span>
            <span className="font-semibold">{value.tone === "ok" ? okPrefix : errorPrefix}</span>{" "}
            {value.text}
          </span>
        </p>
      ) : null}
    </div>
  );
}
