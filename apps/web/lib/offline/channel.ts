import type { QueueScope } from "./types";

/**
 * Tells the other tabs of this browser that the stored queue changed, so every POS tab shows the same counts. Missing
 * `BroadcastChannel` (old browsers) only means a tab learns of a change at its next replay or reload.
 */
const name = (scope: QueueScope) => `hm-offline:${scope.tenantId}:${scope.userId}`;

export function notifyQueueChanged(scope: QueueScope): void {
  try {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(name(scope));
    channel.postMessage("changed");
    channel.close();
  } catch {
    // nothing to tell
  }
}

/** Calls `onChange` when another tab changes the queue; returns the unsubscribe. */
export function onQueueChanged(scope: QueueScope, onChange: () => void): () => void {
  try {
    if (typeof BroadcastChannel === "undefined") return () => {};
    const channel = new BroadcastChannel(name(scope));
    channel.onmessage = () => onChange();
    return () => channel.close();
  } catch {
    return () => {};
  }
}
