import type { Metadata } from "next";
import { Badge, Card, GridIcon } from "@/components/ui";

// The layout redirects signed-out visitors, so instant validation cannot render
// this segment (dev-only error). Opt this segment out; the layout is `false` too.
export const instant = false;

export const metadata: Metadata = { title: "POS", robots: { index: false } };

export default function PosPage() {
  return (
    <Card as="section" className="flex min-h-64 flex-col items-start gap-3 sm:px-8 sm:py-8">
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-pill bg-brand-soft text-brand-ink"
      >
        <GridIcon size={24} />
      </span>
      <h1 className="font-serif text-5xl leading-[1.06] tracking-tight text-ink">POS</h1>
      <p className="text-body text-ink-muted">Table map, orders and bills arrive in phase 3.</p>
      <ul className="flex flex-wrap gap-2" aria-label="Coming soon">
        <li>
          <Badge>Table map</Badge>
        </li>
        <li>
          <Badge>Orders</Badge>
        </li>
        <li>
          <Badge>Bills</Badge>
        </li>
      </ul>
    </Card>
  );
}
