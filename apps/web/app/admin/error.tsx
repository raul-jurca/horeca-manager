"use client";

import { ADMIN_COPY } from "@/lib/copy/admin";
import { Button } from "@/components/ui";

export default function AdminRouteError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const c = ADMIN_COPY.loadError;
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 sm:px-8">
      <div
        role="alert"
        className="flex flex-col items-start gap-3 rounded-card border border-line bg-surface p-6"
      >
        <h1 className="text-title font-semibold text-ink">{c.title}</h1>
        <p className="text-body text-ink-muted">{c.body}</p>
        <Button onClick={reset}>{c.retry}</Button>
      </div>
    </main>
  );
}
