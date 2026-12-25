import type { QueueSettings, TenantRole } from "@repo/shared";
import type { StaffQueueEntry, StaffQueueSnapshot } from "@/lib/queue/types";

/** Test fixtures for the staff queue components. */
export const NOW = "2027-01-10T18:00:00.000Z";
export const SALON = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const TERRACE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export function makeEntry(over: Partial<StaffQueueEntry> = {}): StaffQueueEntry {
  return {
    id: "e1",
    name: "Elena Popescu",
    party: 4,
    phone: null,
    area_id: null,
    source: "online",
    status: "waiting",
    rank: 1,
    sort_key: 1,
    table_id: null,
    table_label: null,
    joined_at: "2027-01-10T17:48:00.000Z",
    called_at: null,
    eta_minutes: 5,
    ...over,
  };
}

export function makeSnapshot(
  entries: StaffQueueEntry[],
  over: Partial<StaffQueueSnapshot> = {},
  role: TenantRole = "host",
): StaffQueueSnapshot {
  return {
    tenantId: "tenant-1",
    role,
    timezone: "UTC",
    serverNow: NOW,
    etaInputs: {
      server_now: NOW,
      avg_turn_minutes: 60,
      tables: [{ capacity: 4, area_id: null, free_at: null }],
      entries: entries
        .filter((e) => e.rank !== null)
        .map((e) => ({ party: e.party, area_id: e.area_id, position: e.rank as number })),
    },
    entries,
    groups: entries.length,
    people: entries.reduce((n, e) => n + e.party, 0),
    nextWaitMinutes: entries.find((e) => e.rank === 1)?.eta_minutes ?? null,
    ...over,
  };
}

export const SETTINGS: QueueSettings = {
  tenant_id: "tenant-1",
  accepting: true,
  max_waiting: 30,
  max_party: 8,
  avg_turn_minutes: 60,
  call_timeout_minutes: 10,
  created_at: NOW,
  updated_at: NOW,
};
