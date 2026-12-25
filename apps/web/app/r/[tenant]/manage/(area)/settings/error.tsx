"use client";

import { SETTINGS_COPY } from "@/lib/copy/manage-settings";
import { Button } from "@/components/ui";

export default function Error({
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
      <h1 className="text-title font-semibold text-ink">{SETTINGS_COPY.loadError.title}</h1>
      <p className="text-body text-ink-muted">{SETTINGS_COPY.loadError.body}</p>
      <Button onClick={reset}>{SETTINGS_COPY.loadError.retry}</Button>
    </div>
  );
}
