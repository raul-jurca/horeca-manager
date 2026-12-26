import {
  GUEST_REQUEST_DONE_VISIBLE_MINUTES,
  type GuestRequestKind,
  type GuestRequestLive,
} from "@repo/shared";

/**
 * What the guest sees for each kind of request (spec 008 AC 9). Pure: the page polls `guest_request_status`, which
 * already applies the computed expiry (an expired request is simply absent), and this turns its rows into one view per
 * kind. No staff name is ever part of it (AC 7).
 *
 * - `open`: sent, not taken; the device that sent it may cancel.
 * - `taken`: a waiter is coming; no cancel.
 * - `done`: finished within the last 10 minutes: "Done at 20:41" under the button, the block is otherwise idle.
 *
 * `extras` can hold an `open` and a `taken` request at once: once taken, a second "We also need" starts a new one (AC 12).
 */
export type KindView = {
  open: GuestRequestLive | null;
  taken: GuestRequestLive | null;
  /** ISO time of the most recent request done within the visible window, or null. */
  doneAt: string | null;
};

export type GuestViews = Record<GuestRequestKind, KindView>;

export function guestRequestViews(
  requests: readonly GuestRequestLive[],
  nowMs: number,
): GuestViews {
  const empty = (): KindView => ({ open: null, taken: null, doneAt: null });
  const views: GuestViews = { call: empty(), bill: empty(), extras: empty() };
  const window = GUEST_REQUEST_DONE_VISIBLE_MINUTES * 60_000;
  for (const r of requests) {
    const v = views[r.kind];
    if (r.status === "open") {
      if (!v.open) v.open = r;
    } else if (r.status === "taken") {
      if (!v.taken) v.taken = r;
    } else if (r.done_at) {
      const t = Date.parse(r.done_at);
      if (Number.isFinite(t) && nowMs - t < window && (!v.doneAt || t > Date.parse(v.doneAt))) {
        v.doneAt = r.done_at;
      }
    }
  }
  return views;
}

/** The block is "idle" (its form is shown) when nothing of that kind is open. A taken extras request does not block a new one. */
export function isIdle(kind: GuestRequestKind, view: KindView): boolean {
  return kind === "extras" ? view.open === null : view.open === null && view.taken === null;
}

/** HH:MM in the restaurant's time zone, for "Done at 20:41". */
export function clockIn(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(new Date(iso));
}
