import type { Metadata } from "next";

// The layout redirects signed-out visitors, so instant validation cannot render
// this segment (dev-only error). Opt this segment out; the layout is `false` too.
export const instant = false;

export const metadata: Metadata = { title: "POS", robots: { index: false } };

export default function PosPage() {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">POS</h1>
      <p className="mt-2 text-neutral-700">Table map, orders and bills arrive in phase 3.</p>
    </>
  );
}
