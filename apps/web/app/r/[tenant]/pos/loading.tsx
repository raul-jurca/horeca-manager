import { Card } from "@/components/ui";

export default function PosLoading() {
  return (
    <Card
      as="section"
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex min-h-64 flex-col items-start gap-3 sm:px-8 sm:py-8"
    >
      <span aria-hidden="true" className="size-12 animate-pulse rounded-pill bg-line" />
      <span aria-hidden="true" className="h-12 w-40 animate-pulse rounded-lg bg-line" />
      <p className="text-body text-ink-muted">Loading…</p>
    </Card>
  );
}
