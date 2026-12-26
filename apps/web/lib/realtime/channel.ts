import { idSchema } from "@repo/shared";

/** Topics a tenant channel can carry: `orders` (phase 3), `plan` (the demo plan switch, spec 013), `reservations` (spec 004), `queue` (spec 005), `tables` (spec 006) and `requests` (spec 008). */
export type TenantTopic = "orders" | "plan" | "reservations" | "queue" | "tables" | "requests";

/** Channel names are `tenant:<tenantId>:<topic>` (CLAUDE.md). Throws on a non-uuid tenant id. */
export function tenantChannelName(tenantId: string, topic: TenantTopic): string {
  return `tenant:${idSchema.parse(tenantId)}:${topic}`;
}

export type Debounced = { (): void; cancel(): void };

/** Trailing debounce: a burst of calls runs `fn` once, `waitMs` after the last one. */
export function debounce(fn: () => void, waitMs: number): Debounced {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const debounced = (() => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      fn();
    }, waitMs);
  }) as Debounced;
  debounced.cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return debounced;
}

/*
 * A tab-local signal that a tenant topic changed. A Supabase client hands out ONE channel per topic name, so two
 * components of a page cannot both subscribe to `tenant:<id>:orders`. The page that owns the subscription
 * (`useTenantChannel`) announces each broadcast here, and a component that only needs to know (the nav badge of
 * spec 008) listens instead of subscribing a second time.
 */

const EVENT = "hm:tenant-change";

export function emitTenantChange(topic: TenantTopic): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<TenantTopic>(EVENT, { detail: topic }));
}

/** Calls `cb` on each announcement of `topic`; returns the unsubscribe function. */
export function onTenantChange(topic: TenantTopic, cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (e: Event) => {
    if ((e as CustomEvent<TenantTopic>).detail === topic) cb();
  };
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
