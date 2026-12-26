import type { MessageRow, StaffDaySnapshot, StaffReservationRow } from "@/lib/reservations/types";
import { localDayString } from "@/lib/domain/reservations/day";

export const TZ = "Europe/Bucharest";
export const MIN = 60_000;

/** A booking `offsetMin` minutes from now (negative: already started). */
export function makeRow(
  over: Partial<StaffReservationRow> & { offsetMin?: number } = {},
): StaffReservationRow {
  const { offsetMin = 60, ...rest } = over;
  const start = Date.now() + offsetMin * MIN;
  return {
    id: "r1",
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + 120 * MIN).toISOString(),
    party: 4,
    name: "Ionescu",
    phone: "+40721000111",
    email: null,
    notify_channel: "phone",
    note: null,
    status: "booked",
    table_id: "t1",
    source: "staff",
    erased_at: null,
    ...rest,
  };
}

export function makeMessage(over: Partial<MessageRow> = {}): MessageRow {
  return {
    id: "m1",
    reservation_id: "r1",
    channel: "phone",
    template: "reservation_confirmed",
    status: "held",
    attempts: 0,
    last_error: null,
    redacted_at: null,
    created_at: new Date(Date.now() - 10 * MIN).toISOString(),
    reservation: {
      name: "Ionescu",
      starts_at: new Date(Date.now() + 60 * MIN).toISOString(),
      phone: "+40721000111",
    },
    ...over,
  };
}

export function makeSnapshot(over: Partial<StaffDaySnapshot> = {}): StaffDaySnapshot {
  return {
    tenantId: "00000000-0000-4000-8000-000000000001",
    timezone: TZ,
    role: "waiter",
    day: localDayString(Date.now(), TZ),
    serverTime: new Date().toISOString(),
    reservations: [],
    toConfirm: [],
    messages: [],
    settings: {
      tenant_id: "00000000-0000-4000-8000-000000000001",
      duration: 120,
      min_lead: 60,
      horizon_days: 14,
      max_party: 8,
      auto_confirm_max: 6,
      accepting: true,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    },
    tables: [
      { id: "t1", label: "T1", seats: 4 },
      { id: "t2", label: "T2", seats: 6 },
    ],
    archivedTables: [],
    ...over,
  };
}
