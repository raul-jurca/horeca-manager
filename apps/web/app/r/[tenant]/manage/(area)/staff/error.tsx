"use client";

import { STAFF_COPY } from "@/lib/copy/manage-staff";
import { Button } from "@/components/ui";

export default function StaffError({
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
      <h1 className="text-title font-semibold text-ink">{STAFF_COPY.loadError.title}</h1>
      <p className="text-body text-ink-muted">{STAFF_COPY.loadError.body}</p>
      <Button onClick={reset}>{STAFF_COPY.loadError.retry}</Button>
    </div>
  );
}
