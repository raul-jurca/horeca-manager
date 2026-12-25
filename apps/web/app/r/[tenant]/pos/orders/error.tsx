"use client";

import { Button } from "@/components/ui";
import { ORDERS_COPY } from "@/lib/copy/pos";

export default function OrdersError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-card border border-line bg-surface p-6"
    >
      <h1 className="text-title font-semibold text-ink">{ORDERS_COPY.errorTitle}</h1>
      <p className="text-body text-ink-muted">Check the connection and try again.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
