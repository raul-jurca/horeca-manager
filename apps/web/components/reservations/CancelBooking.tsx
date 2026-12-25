"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { cancelGuestBooking } from "@/app/r/[tenant]/book/actions";
import { reservationsCopy } from "@/lib/copy/reservations";

const copy = reservationsCopy.link;

/** Id of the page heading: focus returns to it once the booking is cancelled and the page shows the new state. */
export const BOOKING_TITLE_ID = "booking-title";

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
        setError(res.error.code === "already_started" ? copy.alreadyStarted : copy.cancelFailed);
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
      {error ? (
        <p role="alert" className="text-body font-medium text-danger-ink">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
          {copy.keepCancel}
        </Button>
        <Button variant="danger" onClick={cancel} loading={pending}>
          {pending ? copy.cancelling : copy.cancel}
        </Button>
      </div>
    </div>
  );
}
