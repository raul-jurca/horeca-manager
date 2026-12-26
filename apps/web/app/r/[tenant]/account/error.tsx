"use client";

import { ACCOUNT_COPY } from "@/lib/copy/account";
import { Button, Card } from "@/components/ui";

export default function AccountError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const c = ACCOUNT_COPY.load;
  return (
    <Card role="alert" className="flex flex-col items-start gap-3">
      <h1 className="text-title font-semibold text-ink">{c.title}</h1>
      <p className="text-body text-ink-muted">{c.body}</p>
      <Button onClick={reset}>{c.retry}</Button>
    </Card>
  );
}
