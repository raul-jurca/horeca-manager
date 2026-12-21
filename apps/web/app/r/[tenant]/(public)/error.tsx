"use client";

import { Button } from "@/components/ui";

/** Error boundary for the public pages: a retry, no details leaked. */
export default function PublicError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 px-5 py-12 text-center">
      <h1 className="font-serif text-[40px] leading-[44px] tracking-tight text-ink">
        Something went wrong
      </h1>
      <p className="text-body text-ink-muted">We could not load this page. Please try again.</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
