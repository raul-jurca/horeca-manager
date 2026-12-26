import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createIdbStore } from "./idb-store";
import {
  addToOtherOrder,
  discardItem,
  dropQueuedAdd,
  enqueue,
  isOld,
  orderRefOf,
  patchQueuedAdd,
  retryItem,
} from "./queue";
import { MAX_ITEM_AGE_MS, MAX_QUEUE_ITEMS, type NewQueueItem, type QueueScope } from "./types";

const A: QueueScope = { tenantId: "t1", userId: "waiter-a" };
const B: QueueScope = { tenantId: "t1", userId: "waiter-b" };
const OTHER_TENANT: QueueScope = { tenantId: "t2", userId: "waiter-a" };

let n = 0;
const item = (over: Partial<NewQueueItem> = {}): NewQueueItem => ({
  key: `key-${++n}`,
  action: "addLine",
  input: { order_id: "o1", menu_item_id: "m1", quantity: 1, note: null },
  tableId: "tbl",
  tableLabel: "5",
  orderRef: orderRefOf.id("o1"),
  ...over,
});

let factory: IDBFactory;
beforeEach(() => {
  factory = new IDBFactory();
  n = 0;
});

describe("the IndexedDB queue (spec 007 AC 32)", () => {
  it("keeps items in creation order and survives a reload", async () => {
    const store = createIdbStore(factory);
    for (let i = 0; i < 3; i++) await enqueue(store, A, item(), 1000 + i);
    // "reload": a new store object on the same database
    const again = createIdbStore(factory);
    expect((await again.list(A)).map((i) => i.key)).toEqual(["key-1", "key-2", "key-3"]);
    expect((await again.list(A)).map((i) => i.seq)).toEqual([1, 2, 3]);
  });

  it("holds each user's and each restaurant's items apart", async () => {
    const store = createIdbStore(factory);
    await enqueue(store, A, item(), 1);
    await enqueue(store, B, item(), 1);
    await enqueue(store, OTHER_TENANT, item(), 1);
    expect((await store.list(A)).map((i) => i.key)).toEqual(["key-1"]);
    expect((await store.list(B)).map((i) => i.key)).toEqual(["key-2"]);
    expect(await store.clear(A)).toBe(1);
    expect(await store.list(A)).toEqual([]);
    expect(await store.list(B)).toHaveLength(1);
    expect(await store.list(OTHER_TENANT)).toHaveLength(1);
  });

  it("refuses the 201st item and stores nothing more", async () => {
    const store = createIdbStore(factory);
    for (let i = 0; i < MAX_QUEUE_ITEMS; i++) {
      expect((await enqueue(store, A, item(), 1)).ok).toBe(true);
    }
    expect(await enqueue(store, A, item(), 1)).toEqual({ ok: false, reason: "full" });
    expect(await store.list(A)).toHaveLength(MAX_QUEUE_ITEMS);
    // the limit is per user: another waiter still queues
    expect((await enqueue(store, B, item(), 1)).ok).toBe(true);
  });

  it("counts an item as old after 12 hours, from creation or from the last retry", () => {
    expect(isOld({ createdAt: 0 }, MAX_ITEM_AGE_MS)).toBe(false);
    expect(isOld({ createdAt: 0 }, MAX_ITEM_AGE_MS + 1)).toBe(true);
    expect(isOld({ createdAt: 0, retriedAt: 10 * 3600_000 }, 13 * 3600_000)).toBe(false);
  });
});

describe("resolving items", () => {
  it("retry puts an item back to pending and restarts its age", async () => {
    const store = createIdbStore(factory);
    const { item: added } = (await enqueue(store, A, item(), 1000)) as { item: { key: string } };
    const stored = (await store.list(A))[0]!;
    await store.put({ ...stored, state: "attention", problem: { kind: "old", message: "x" } });
    await retryItem(store, A, added.key, 5000);
    const [after] = await store.list(A);
    expect(after).toMatchObject({ state: "pending", retriedAt: 5000, attempts: 0 });
    expect(after!.problem).toBeUndefined();
  });

  it("discarding an open item takes the items that depend on it, and nothing else", async () => {
    const store = createIdbStore(factory);
    const open = item({
      key: "open",
      action: "openOrder",
      input: { table_id: "tbl" },
      orderRef: orderRefOf.key("open"),
    });
    await enqueue(store, A, open, 1);
    await enqueue(
      store,
      A,
      item({ input: { order_key: "open" }, orderRef: orderRefOf.key("open") }),
      2,
    );
    await enqueue(store, A, item({ orderRef: orderRefOf.key("open") }), 3);
    await enqueue(store, A, item({ key: "unrelated" }), 4);
    expect(await discardItem(store, A, "open")).toBe(3);
    expect((await store.list(A)).map((i) => i.key)).toEqual(["unrelated"]);
  });

  it("'add to that order' points the dependants at the other order and drops the open item", async () => {
    const store = createIdbStore(factory);
    await enqueue(
      store,
      A,
      item({
        key: "open",
        action: "openOrder",
        input: { table_id: "tbl" },
        orderRef: orderRefOf.key("open"),
      }),
      1,
    );
    await enqueue(
      store,
      A,
      item({
        key: "add",
        input: { order_key: "open", menu_item_id: "m" },
        orderRef: orderRefOf.key("open"),
      }),
      2,
    );
    const [open] = await store.list(A);
    // before the server answered POS17 there is nothing to add to
    expect(await addToOtherOrder(store, A, "open")).toBe(false);
    await store.put({
      ...open!,
      state: "attention",
      problem: { kind: "elsewhere", message: "m", otherOrderId: "o-other" },
    });
    expect(await addToOtherOrder(store, A, "open")).toBe(true);
    const rest = await store.list(A);
    expect(rest).toHaveLength(1);
    expect(rest[0]).toMatchObject({ key: "add", orderRef: "id:o-other" });
    expect(rest[0]!.input).toEqual({ order_id: "o-other", menu_item_id: "m" });
  });

  it("changes or drops a queued add in place, only while it is waiting", async () => {
    const store = createIdbStore(factory);
    await enqueue(store, A, item({ key: "add" }), 1);
    expect(await patchQueuedAdd(store, A, "add", { quantity: 3, note: "no salt" })).toBe(true);
    expect((await store.list(A))[0]!.input).toMatchObject({ quantity: 3, note: "no salt" });
    const stored = (await store.list(A))[0]!;
    await store.put({ ...stored, state: "attention" });
    expect(await patchQueuedAdd(store, A, "add", { quantity: 9 })).toBe(false);
    expect(await dropQueuedAdd(store, A, "add")).toBe(true);
    expect(await store.list(A)).toEqual([]);
    expect(await dropQueuedAdd(store, A, "add")).toBe(false);
  });
});
