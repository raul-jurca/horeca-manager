"use client";

import { useEffect, useRef } from "react";
import { Notice } from "@/components/ui";

export type FormNoticeValue = { tone: "ok" | "error"; text: string; id: number } | null;

let counter = 0;
/** A new notice; the `id` makes the same text announce and take focus again. */
export function notice(tone: "ok" | "error", text: string): FormNoticeValue {
  counter += 1;
  return { tone, text, id: counter };
}

/**
 * The result line of a form: a `Notice` (success is a polite status, an error is an alert, both with an icon and a
 * word) that is mounted afresh for every result, so a screen reader announces it, and that takes focus when it appears
 * so a keyboard user lands on the result. `Notice` itself does not move focus; that is all this adds.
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
  const ref = useRef<HTMLDivElement>(null);
  const id = value?.id;
  useEffect(() => {
    if (id !== undefined) ref.current?.focus();
  }, [id]);
  return (
    <div className="empty:hidden">
      {value ? (
        <Notice
          key={value.id}
          ref={ref}
          tabIndex={-1}
          tone={value.tone === "ok" ? "success" : "danger"}
          label={value.tone === "ok" ? okPrefix : errorPrefix}
          className="focus-ring"
        >
          {" "}
          {value.text}
        </Notice>
      ) : null}
    </div>
  );
}
