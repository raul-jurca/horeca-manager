import {
  MAX_ITEM_AGE_MS,
  MAX_QUEUE_ITEMS,
  type NewQueueItem,
  type QueueItem,
  type QueueScope,
  type QueueStore,
} from "./types";

/** Operations on the stored queue (spec 007 AC 32 to 35). Every function is per scope: another user's items are never read. */

/** `id:<uuid>` for an order on the server, `key:<uuid>` for one that is still only an open item. */
export const orderRefOf = {
  id: (orderId: string) => `id:${orderId}`,
  key: (openKey: string) => `key:${openKey}`,
};

/** An item is old when it was created, or last retried, more than 12 hours ago. */
export function isOld(item: Pick<QueueItem, "createdAt" | "retriedAt">, now: number): boolean {
  return now - (item.retriedAt ?? item.createdAt) > MAX_ITEM_AGE_MS;
}

export type EnqueueResult = { ok: true; item: QueueItem } | { ok: false; reason: "full" };

/** Add an item at the end. Refused, with nothing stored, when the user already has 200. */
export function enqueue(
  store: QueueStore,
  scope: QueueScope,
  item: NewQueueItem,
  now: number,
): Promise<EnqueueResult> {
  return store.add(scope, item, now, MAX_QUEUE_ITEMS);
}

/** The items that cannot go on until the open item of `openKey` is resolved: everything on the order it creates. */
export function dependentsOf(items: readonly QueueItem[], openItem: QueueItem): QueueItem[] {
  const ref = orderRefOf.key(openItem.key);
  return items.filter((i) => i.key !== openItem.key && i.orderRef === ref);
}

/** Point every item of the order `key:<openKey>` at a server order, so a replay never needs the open item again. */
export async function rewriteDependents(
  store: QueueStore,
  items: QueueItem[],
  openKey: string,
  serverOrderId: string,
): Promise<void> {
  const ref = orderRefOf.key(openKey);
  for (const item of items) {
    if (item.orderRef !== ref) continue;
    const input: Record<string, unknown> = { ...item.input, order_id: serverOrderId };
    delete input.order_key;
    item.input = input;
    item.orderRef = orderRefOf.id(serverOrderId);
    await store.put(item);
  }
}

/** "Retry": back to pending, counted from now, so an old item is sent when the waiter asks. */
export async function retryItem(
  store: QueueStore,
  scope: QueueScope,
  key: string,
  now: number,
): Promise<void> {
  const item = (await store.list(scope)).find((i) => i.key === key);
  if (!item || item.state !== "attention") return;
  await store.put({ ...item, state: "pending", problem: undefined, attempts: 0, retriedAt: now });
}

/**
 * "Discard". An open item takes the items that depend on it along (they have no order to go to). Returns how many
 * items were removed.
 */
export async function discardItem(
  store: QueueStore,
  scope: QueueScope,
  key: string,
): Promise<number> {
  const items = await store.list(scope);
  const item = items.find((i) => i.key === key);
  if (!item) return 0;
  const gone = item.action === "openOrder" ? [item, ...dependentsOf(items, item)] : [item];
  for (const g of gone) await store.delete(g.key);
  return gone.length;
}

/**
 * "Add to that order": the offline order's key now means the open order found on the table (POS17's detail). The open
 * item is dropped, its dependants point at that order and are replayed next. Nothing is merged without this choice.
 */
export async function addToOtherOrder(
  store: QueueStore,
  scope: QueueScope,
  key: string,
): Promise<boolean> {
  const items = await store.list(scope);
  const item = items.find((i) => i.key === key);
  const other = item?.problem?.otherOrderId;
  if (!item || item.action !== "openOrder" || item.problem?.kind !== "elsewhere" || !other) {
    return false;
  }
  await rewriteDependents(store, items, item.key, other);
  await store.delete(item.key);
  return true;
}

/**
 * Change a line that is still only a queued "add": the quantity or note is rewritten on the add itself, so no edit item
 * (which would need the line's server id) is needed. False when that item is no longer waiting.
 */
export async function patchQueuedAdd(
  store: QueueStore,
  scope: QueueScope,
  key: string,
  patch: { quantity?: number; note?: string | null },
): Promise<boolean> {
  const item = (await store.list(scope)).find((i) => i.key === key);
  if (!item || item.action !== "addLine" || item.state !== "pending") return false;
  await store.put({ ...item, input: { ...item.input, ...patch } });
  return true;
}

/** Remove a queued "add" that never reached the server. False when it is gone or not an add. */
export async function dropQueuedAdd(
  store: QueueStore,
  scope: QueueScope,
  key: string,
): Promise<boolean> {
  const item = (await store.list(scope)).find((i) => i.key === key);
  if (!item || item.action !== "addLine") return false;
  await store.delete(item.key);
  return true;
}
