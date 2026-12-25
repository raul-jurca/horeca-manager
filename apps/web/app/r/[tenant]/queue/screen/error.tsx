"use client";

import { useEffect } from "react";
import { queueCopy } from "@/lib/copy/queue";

/** A TV has nobody to tap "try again": retry by itself every 15 s and say so. */
export default function QueueScreenError({ reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    const id = setInterval(reset, 15_000);
    return () => clearInterval(id);
  }, [reset]);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas p-12 text-center">
      <h1 className="font-serif text-[clamp(2.5rem,5vw,5rem)] text-ink">
        {queueCopy.screen.errorTitle}
      </h1>
      <p role="status" className="text-[clamp(1.25rem,2vw,2.25rem)] text-ink-muted">
        {queueCopy.screen.errorBody}
      </p>
    </main>
  );
}
