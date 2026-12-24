"use client";

import { useSyncExternalStore } from "react";

const TICK_MS = 30_000;

function subscribe(onChange: () => void) {
  const id = setInterval(onChange, TICK_MS);
  return () => clearInterval(id);
}

// Rounded to the tick so the snapshot is stable between ticks (useSyncExternalStore requires it).
function getSnapshot() {
  return Math.floor(Date.now() / TICK_MS) * TICK_MS;
}

/** Client clock in ms, refreshed every 30 s. 0 on the server and during hydration. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, () => 0);
}
