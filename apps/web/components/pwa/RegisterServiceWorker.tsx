"use client";

import { useEffect } from "react";

/**
 * Registers `/sw.js` on the POS, on `/manage` and on the queue live page (spec 007 AC 29). Public pages never render
 * it. Production only: in development the build files are not immutable, and a cache-first worker would serve stale ones.
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // no worker: the page works as before, only without the offline fallback
    });
  }, []);
  return null;
}
