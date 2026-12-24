"use client";

import { Button } from "@/components/ui";
import { STATION_COPY } from "@/lib/copy/pos";

export function StationError({ reset }: { reset: () => void }) {
  return (
    <div
      data-theme="dark"
      role="alert"
      className="flex flex-col items-start gap-3 rounded-card bg-canvas p-6 text-ink"
    >
      <h1 className="text-title font-semibold">{STATION_COPY.errorTitle}</h1>
      <p className="text-body text-ink-muted">{STATION_COPY.errorBody}</p>
      <Button onClick={reset}>{STATION_COPY.retry}</Button>
    </div>
  );
}
