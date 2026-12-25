"use client";

import { MENU_COPY } from "@/lib/copy/manage-settings";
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
      <h1 className="text-title font-semibold text-ink">{MENU_COPY.loadError.title}</h1>
      <p className="text-body text-ink-muted">{MENU_COPY.loadError.body}</p>
      <Button onClick={reset}>{MENU_COPY.loadError.retry}</Button>
    </div>
  );
}
