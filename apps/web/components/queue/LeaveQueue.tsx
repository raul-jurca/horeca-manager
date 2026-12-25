"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { leaveQueue } from "@/app/r/[tenant]/queue/actions";
import { Button, Notice, PendingButton } from "@/components/ui";
import { queueCopy } from "@/lib/copy/queue";

const copy = queueCopy.live;

/** "Leave the queue" with a confirm step. Calls `onLeft` once the server confirms (the page then polls). */
export function LeaveQueue({
  slug,
  token,
  onLeft,
}: {
  slug: string;
  token: string;
  onLeft: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const stayRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const questionId = useId();

  useEffect(() => {
    if (confirming) stayRef.current?.focus();
  }, [confirming]);

  function cancel() {
    setConfirming(false);
    requestAnimationFrame(() => openRef.current?.focus());
  }

  function confirm() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await leaveQueue(slug, { token });
        if (res.ok) {
          onLeft();
          return;
        }
        setError(res.error.message);
      } catch {
        setError(queueCopy.errors.internal);
      }
    });
  }

  if (!confirming) {
    return (
      <Button
        ref={openRef}
        variant="ghost"
        onClick={() => setConfirming(true)}
        className="w-full text-danger-ink"
      >
        {copy.leave}
      </Button>
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="space-y-3 rounded-card border border-line-strong bg-surface p-4"
    >
      <p id={questionId} className="text-body font-medium text-ink">
        {copy.leaveConfirm}
      </p>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <div className="grid grid-cols-2 gap-2">
        <Button ref={stayRef} variant="outline" onClick={cancel} disabled={pending}>
          {copy.leaveConfirmNo}
        </Button>
        <PendingButton
          variant="danger"
          onClick={confirm}
          pending={pending}
          pendingLabel={copy.leaving}
        >
          {copy.leaveConfirmYes}
        </PendingButton>
      </div>
    </div>
  );
}
