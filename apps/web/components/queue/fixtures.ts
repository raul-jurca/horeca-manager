import type { QueueLive } from "@repo/shared";
import type { QueueEtaInputs } from "@/lib/domain/queue/eta";
import type { LiveSnapshot, ScreenSnapshot, StatusSnapshot } from "@/lib/queue/poll-fetch";

export const TOKEN = "00000000000000000000000000000b01";
export const NOW = "2026-12-25T18:00:00.000Z";

export const inputs = (over: Partial<QueueEtaInputs> = {}): QueueEtaInputs => ({
  server_now: NOW,
  avg_turn_minutes: 60,
  tables: [{ capacity: 4, area_id: null, free_at: "2026-12-25T18:20:00.000Z" }],
  entries: [],
  ...over,
});

export const statusSnapshot = (over: Partial<StatusSnapshot> = {}): StatusSnapshot => ({
  status: { groups: 0, accepting: true, max_party: 6, open_now: true },
  inputs: inputs(),
  estimates: [],
  serverNow: NOW,
  ...over,
});

export const live = (over: Partial<QueueLive> = {}): QueueLive => ({
  status: "waiting",
  queue_position: 3,
  groups_ahead: 2,
  party: 4,
  name: "Elena Popescu",
  joined_at: "2026-12-25T17:30:00.000Z",
  table_label: null,
  restaurant_name: "Bistro",
  restaurant_phone: "+40 21 555 0100",
  ...over,
});

export const liveSnapshot = (
  over: Partial<QueueLive> = {},
  minutes: number | null = 10,
): LiveSnapshot => ({
  live: live(over),
  estimate: minutes === null ? null : { position: 3, eta_minutes: minutes },
  serverNow: NOW,
});

export const screenSnapshot = (over: Partial<ScreenSnapshot> = {}): ScreenSnapshot => ({
  rows: [],
  estimates: [],
  inputs: inputs(),
  serverNow: NOW,
  ...over,
});

/** Make the browser look like it supports (or lacks) Web Push, for the "Notify me" visibility matrix. */
export function setPushSupport(support: "full" | "no-push-manager" | "no-service-worker") {
  const w = window as unknown as Record<string, unknown>;
  const n = navigator as unknown as Record<string, unknown>;
  if (support !== "no-push-manager") w.PushManager = class {};
  else delete w.PushManager;
  w.Notification = Object.assign(class {}, {
    permission: "default",
    requestPermission: async () => "granted",
  });
  if (support !== "no-service-worker") n.serviceWorker = {};
  else delete n.serviceWorker;
}

export function clearPushSupport() {
  const w = window as unknown as Record<string, unknown>;
  const n = navigator as unknown as Record<string, unknown>;
  delete w.PushManager;
  delete w.Notification;
  delete n.serviceWorker;
}
