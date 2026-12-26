import { vi } from "vitest";
import type { QueueItem } from "@/lib/offline/types";
import { DISABLED_OFFLINE, type OfflineApi } from "./OfflineProvider";

/** Test fixtures for the offline queue's components: an enabled API whose calls are spies, and queue items. */
export function makeOfflineApi(over: Partial<OfflineApi> = {}): OfflineApi {
  return {
    ...DISABLED_OFFLINE,
    enabled: true,
    getItems: () => over.items ?? [],
    shouldQueue: () => false,
    enqueue: vi.fn(async () => ({ ok: true as const })),
    patchAdd: vi.fn(async () => true),
    dropAdd: vi.fn(async () => true),
    retry: vi.fn(async () => {}),
    discard: vi.fn(async () => 1),
    addToThatOrder: vi.fn(async () => true),
    reportNetworkFailure: vi.fn(),
    ...over,
  };
}

export function queueItem(over: Partial<QueueItem> = {}): QueueItem {
  return {
    key: "k1",
    tenantId: "t",
    userId: "u",
    seq: 1,
    action: "addLine",
    input: { order_id: "o1", menu_item_id: "i1", quantity: 1, note: null },
    tableId: "tb",
    tableLabel: "S1",
    orderRef: "id:o1",
    createdAt: Date.UTC(2027, 0, 14, 12),
    attempts: 0,
    state: "pending",
    ...over,
  };
}
