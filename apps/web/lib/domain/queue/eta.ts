/**
 * Queue estimate (spec 005 AC 1, plan 005 U1). The only place an estimate is computed: the first
 * server render, the live page, the TV, the public card and /pos all run this over the output of
 * `queue_eta_inputs`. Pure and dependency-free, so it runs on the server and in the browser.
 */

export type EtaTable = {
  capacity: number;
  area_id: string | null;
  /** ISO instant the table frees up; null means free now. Computed in SQL. */
  free_at: string | null;
};

export type EtaEntry = {
  party: number;
  /** null means "anywhere". */
  area_id: string | null;
  position: number;
};

/** The exact shape `queue_eta_inputs` returns. */
export type QueueEtaInputs = {
  tables: readonly EtaTable[];
  entries: readonly EtaEntry[];
  avg_turn_minutes: number;
  server_now: string;
};

export type EntryEstimate = {
  position: number;
  /** Minutes, rounded up to 5; null means "ask the staff" (no table can ever fit). */
  eta_minutes: number | null;
};

export const ETA_STEP_MINUTES = 5;
/** An occupied table never frees earlier than this far from now. */
export const MIN_OCCUPIED_MINUTES = 5;

const MINUTE_MS = 60_000;

function toMs(value: Date | number | string): number {
  const ms =
    value instanceof Date ? value.getTime() : typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(ms)) throw new RangeError(`Invalid instant: ${String(value)}`);
  return ms;
}

function roundUpMinutes(ms: number): number {
  if (ms <= 0) return 0;
  return Math.ceil(ms / (ETA_STEP_MINUTES * MINUTE_MS)) * ETA_STEP_MINUTES;
}

/**
 * Greedy assignment in queue order. Each entry takes the earliest-free fitting table that matches
 * its area preference (ties: lowest index), and that table is then busy for another
 * `avg_turn_minutes`. Entries come back sorted by `position` (positions must be unique). Table
 * ties are broken by array index, so `queue_eta_inputs` must return tables in a deterministic
 * order (plan 005 Q1: `order by capacity, id`) for every client to show the same number.
 */
export function estimateQueue(
  inputs: Pick<QueueEtaInputs, "tables" | "entries" | "avg_turn_minutes">,
  now: Date | number | string,
): EntryEstimate[] {
  const nowMs = toMs(now);
  if (!Number.isFinite(inputs.avg_turn_minutes)) {
    throw new RangeError(`Invalid avg_turn_minutes: ${inputs.avg_turn_minutes}`);
  }
  const turnMs = Math.max(1, inputs.avg_turn_minutes) * MINUTE_MS;
  const floorMs = nowMs + MIN_OCCUPIED_MINUTES * MINUTE_MS;

  const freeAt = inputs.tables.map((t) =>
    t.free_at === null ? nowMs : Math.max(toMs(t.free_at), floorMs),
  );
  const ordered = inputs.entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.position - b.entry.position || a.index - b.index);

  return ordered.map(({ entry }) => {
    let best = -1;
    inputs.tables.forEach((table, i) => {
      if (table.capacity < entry.party) return;
      if (entry.area_id !== null && table.area_id !== entry.area_id) return;
      if (best === -1 || freeAt[i]! < freeAt[best]!) best = i;
    });
    if (best === -1) return { position: entry.position, eta_minutes: null };
    const start = freeAt[best]!;
    freeAt[best] = start + turnMs;
    return { position: entry.position, eta_minutes: roundUpMinutes(start - nowMs) };
  });
}

/**
 * The wait a new party of `party` would get if it joined now (queued behind everyone waiting).
 * Used by the public card. `null` means "ask the staff".
 */
export function currentWaitForParty(
  inputs: Pick<QueueEtaInputs, "tables" | "entries" | "avg_turn_minutes">,
  now: Date | number | string,
  party: number,
  areaId: string | null = null,
): number | null {
  const last = inputs.entries.reduce((max, e) => Math.max(max, e.position), 0);
  const result = estimateQueue(
    {
      ...inputs,
      entries: [...inputs.entries, { party, area_id: areaId, position: last + 1 }],
    },
    now,
  );
  return result.find((r) => r.position === last + 1)?.eta_minutes ?? null;
}

export function groupsCount(entries: readonly EtaEntry[]): number {
  return entries.length;
}

export function peopleCount(entries: readonly EtaEntry[]): number {
  return entries.reduce((sum, e) => sum + e.party, 0);
}
