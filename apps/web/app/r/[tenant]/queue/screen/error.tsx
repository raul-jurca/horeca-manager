"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";
import { queueCopy } from "@/lib/copy/queue";

/** A TV has nobody to tap "try again": retry by itself every 15 s and say so. */
export default function QueueScreenError({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    // refresh refetches the Server Component that threw; reset alone only re-renders the boundary
    const id = setInterval(() => {
      startTransition(() => {
        router.refresh();
        reset();
      });
    }, 15_000);
    return () => clearInterval(id);
  }, [reset, router]);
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
