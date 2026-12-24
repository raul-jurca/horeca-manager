import { idSchema } from "@repo/shared";

/** Topics a tenant channel can carry. `orders` is the only one in phase 3. */
export type TenantTopic = "orders";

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
