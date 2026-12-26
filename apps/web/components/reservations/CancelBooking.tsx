"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Notice, PendingButton } from "@/components/ui";
import { cancelGuestBooking } from "@/app/r/[tenant]/book/actions";
import { BOOKING_TITLE_ID } from "@/lib/reservations/dom-ids";
import { reservationsCopy } from "@/lib/copy/reservations";

const copy = reservationsCopy.link;

/**
 * Cancel by the private link, with a confirm step. Cancel is idempotent on the server; after the start
 * time it answers `already_started` and the guest is told to call.
 */
export function CancelBooking({ slug, token }: { slug: string; token: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const cancelled = useRef(false);
  const confirmRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  // The page re-renders as "cancelled" and this component goes away: hand focus to the new heading.
  useEffect(
    () => () => {
      if (cancelled.current) document.getElementById(BOOKING_TITLE_ID)?.focus();
    },
    [],
  );

  function cancel() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await cancelGuestBooking(slug, { token });
        if (res.ok) {
          cancelled.current = true;
          router.refresh();
          return;
        }
        setError(
          res.error.code === "already_started"
            ? copy.alreadyStarted
            : res.error.code === "RATE_LIMITED"
              ? res.error.message
              : copy.cancelFailed,
        );
      } catch {
        setError(copy.cancelFailed);
      }
    });
  }

  if (!confirming) {
    return (
      <Button variant="outline" size="block" onClick={() => setConfirming(true)}>
        {copy.cancel}
      </Button>
    );
  }

  return (
    <div
      ref={confirmRef}
      tabIndex={-1}
      role="group"
      aria-labelledby="cancel-confirm-title"
      className="space-y-3 rounded-card border border-line-strong bg-surface p-5 outline-none"
    >
      <p id="cancel-confirm-title" className="text-heading font-semibold text-ink">
        {copy.cancelConfirm}
      </p>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
          {copy.keepCancel}
        </Button>
        <PendingButton
          variant="danger"
          onClick={cancel}
          pending={pending}
          pendingLabel={copy.cancelling}
        >
          {copy.cancel}
        </PendingButton>
      </div>
    </div>
  );
}
