"use client";

import { Button } from "@/components/ui";

/** Opens the browser print dialog; the print stylesheet reduces the page to the A6 QR card. */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      {label}
    </Button>
  );
}
