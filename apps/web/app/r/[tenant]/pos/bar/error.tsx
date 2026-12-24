"use client";

import { StationError } from "@/components/pos/station/StationError";

export default function Error({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <StationError reset={reset} />;
}
