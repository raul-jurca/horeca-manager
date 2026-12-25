import type { ReactNode } from "react";
import { Card } from "@/components/ui";

/** Centered card for the pages outside the staff chrome: forgot password and the reset page. */
export function AuthCard({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="flex flex-1 items-center justify-center bg-canvas px-5 py-10 text-ink sm:px-8">
      <Card as="section" className="w-full max-w-md space-y-6 sm:px-8 sm:py-8">
        <header className="space-y-1">
          {eyebrow ? <p className="text-body font-medium text-ink-muted">{eyebrow}</p> : null}
          <h1 className="text-title font-semibold text-ink">{title}</h1>
        </header>
        {children}
      </Card>
    </main>
  );
}
