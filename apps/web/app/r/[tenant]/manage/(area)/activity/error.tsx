"use client";

import { Button } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";

export default function ActivityError({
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
      <h1 className="text-title font-semibold text-ink">{ACTIVITY_COPY.loadError.title}</h1>
      <p className="text-body text-ink-muted">{ACTIVITY_COPY.loadError.body}</p>
      <Button onClick={reset}>{ACTIVITY_COPY.loadError.retry}</Button>
    </div>
  );
}
