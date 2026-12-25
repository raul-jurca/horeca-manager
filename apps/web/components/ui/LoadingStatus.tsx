"use client";

import { useEffect, useState } from "react";
import { Button } from "./Button";

/** After this long the placeholder offers a way out (spec 014 AC 19). */
export const STILL_LOADING_AFTER_MS = 10_000;

/**
 * The client part of `LoadingRegion`: the hidden status label and, after 10 s, "Still loading…" with
 * a "Try again" button. It reloads the document (`location.reload()`) because `router.refresh()` does
 * not restart a navigation that is still pending. The timer is cleared when the fallback unmounts.
 */
export function LoadingStatus({ what }: { what: string }) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), STILL_LOADING_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <p role="status" className={slow ? "mb-2 text-body text-ink-muted" : "sr-only"}>
        {slow ? "Still loading…" : `Loading ${what}…`}
      </p>
      {slow ? (
        <div className="mb-4">
          <Button type="button" variant="outline" onClick={() => location.reload()}>
            Try again
          </Button>
        </div>
      ) : null}
    </>
  );
}
