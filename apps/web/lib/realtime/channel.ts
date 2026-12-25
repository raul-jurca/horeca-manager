import { idSchema } from "@repo/shared";

/** Topics a tenant channel can carry: `orders` (phase 3), `plan` (the demo plan switch, spec 013) and `reservations` (spec 004). */
export type TenantTopic = "orders" | "plan" | "reservations";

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
