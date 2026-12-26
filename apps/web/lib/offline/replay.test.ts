import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createIdbStore } from "./idb-store";
import { addToOtherOrder, discardItem, enqueue, orderRefOf, retryItem } from "./queue";
import { replayQueue, type LockLike, type ReplayDeps, type SessionState } from "./replay";
import {
  MAX_ITEM_AGE_MS,
  type NewQueueItem,
  type OfflineOps,
  type OpResult,
  type QueueScope,
  type QueueStore,
} from "./types";

const SCOPE: QueueScope = { tenantId: "t1", userId: "waiter-a" };
const OTHER: QueueScope = { tenantId: "t1", userId: "waiter-b" };
const NOW = 1_800_000_000_000;

let store: QueueStore;
beforeEach(() => {
  store = createIdbStore(new IDBFactory());
});

const ok = (data: unknown = {}): OpResult => ({ ok: true, data });
const fail = (code: string, message = code, detail?: string): OpResult => ({
  ok: false,
  error: { code, message, detail },
});

/** Ops that record every call as "name:key-fields" and answer from `answers`. */
function makeOps(answers: Partial<Record<keyof OfflineOps, (input: never) => unknown>> = {}) {
  const calls: string[] = [];
  const make =
    (name: string, key: keyof OfflineOps) =>
    async (_slug: string, input: unknown): Promise<OpResult> => {
      const i = input as Record<string, unknown>;
      calls.push(`${name}:${String(i.client_key ?? i.line_id ?? i.order_id ?? i.table_id)}`);
      await Promise.resolve();
      const custom = answers[key];
      if (custom) return (await custom(input as never)) as OpResult;
      return name === "open" ? ok({ id: `server-${i.client_key}` }) : ok();
    };
  const ops: OfflineOps = {
    openOrder: make("open", "openOrder"),
    addLine: make("add", "addLine"),
    editLine: make("edit", "editLine"),
    removeLine: make("remove", "removeLine"),
    sendOrder: make("send", "sendOrder"),
    orderOfTable: async (_slug, tableId) => {
      calls.push(`read:${tableId}`);
      const custom = answers.orderOfTable;
      if (custom) return (await custom(tableId as never)) as never;
      return { ok: true, data: { orderId: "server-k-open", version: 4, drafts: 2 } };
    },
  };
  return { ops, calls };
}

const deps = (
  ops: OfflineOps,
  over: Partial<ReplayDeps> = {},
  session: SessionState = "ok",
): ReplayDeps => ({
  store,
  scope: SCOPE,
  slug: "bistro",
  ops,
  now: () => NOW,
  checkSession: async () => session,
  ...over,
});

const base = { tableId: "tbl", tableLabel: "5" };
const open = (key = "k-open"): NewQueueItem => ({
  ...base,
  key,
  action: "openOrder",
  input: { table_id: "tbl", guest_count: 2 },
  orderRef: orderRefOf.key(key),
});
const add = (key: string, ref = orderRefOf.key("k-open")): NewQueueItem => ({
  ...base,
  key,
  action: "addLine",
  input: ref.startsWith("key:")
    ? { order_key: ref.slice(4), menu_item_id: "m", quantity: 1, note: null }
    : { order_id: ref.slice(3), menu_item_id: "m", quantity: 1, note: null },
  orderRef: ref,
});
const send = (key: string, ref = orderRefOf.key("k-open")): NewQueueItem => ({
  ...base,
  key,
  action: "sendOrder",
  input: ref.startsWith("key:") ? { order_key: ref.slice(4) } : { order_id: ref.slice(3) },
  orderRef: ref,
});
const queue = async (...items: NewQueueItem[]) => {
  for (const i of items) await enqueue(store, SCOPE, i, NOW - 1000);
};

describe("replay in order (spec 007 AC 34)", () => {
  it("opens the order first, maps its client key to the server id and sends the rest", async () => {
    await queue(open(), add("a1"), add("a2"), send("s1"));
    const { ops, calls } = makeOps();
    const out = await replayQueue(deps(ops), null);
    expect(out).toEqual({ status: "finished", sent: 4 });
    expect(calls).toEqual(["open:k-open", "add:a1", "add:a2", "read:tbl", "send:server-k-open"]);
    expect(await store.list(SCOPE)).toEqual([]);
  });

  it("passes the item's key as the idempotency key and the server id to the line", async () => {
    await queue(open(), add("a1"));
    const seen: unknown[] = [];
    const { ops } = makeOps({
      addLine: (input) => {
        seen.push(input);
        return ok();
      },
    });
    await replayQueue(deps(ops), null);
    expect(seen).toEqual([
      { order_id: "server-k-open", menu_item_id: "m", quantity: 1, note: null, client_key: "a1" },
    ]);
  });

  it("also maps a line queued while the open item was being sent (AC 34, no false 'not opened')", async () => {
    await queue(open(), add("a1"));
    const { ops, calls } = makeOps({
      openOrder: async (input) => {
        // another add to the new order is queued while the server call is in flight
        await enqueue(store, SCOPE, add("late"), NOW - 500);
        return ok({ id: `server-${(input as { client_key: string }).client_key}` });
      },
    });
    const out = await replayQueue(deps(ops), null);
    expect(out).toEqual({ status: "finished", sent: 3 });
    expect(calls).toEqual(["open:k-open", "add:a1", "add:late"]);
    expect(await store.list(SCOPE)).toEqual([]);
  });

  it("stops at the first network failure and keeps every item, in order", async () => {
    await queue(open(), add("a1"), add("a2"));
    let first = true;
    const { ops, calls } = makeOps({
      addLine: () => {
        if (first) {
          first = false;
          throw new TypeError("Failed to fetch");
        }
        return ok();
      },
    });
    expect(await replayQueue(deps(ops), null)).toEqual({ status: "offline", sent: 1 });
    expect(calls).toEqual(["open:k-open", "add:a1"]);
    expect((await store.list(SCOPE)).map((i) => i.key)).toEqual(["a1", "a2"]);
    // the next run continues where it stopped; the open item is not sent again
    expect(await replayQueue(deps(ops), null)).toEqual({ status: "finished", sent: 2 });
    expect(calls.filter((c) => c.startsWith("open"))).toHaveLength(1);
  });

  it("treats a server crash as an item to look at, not as being offline", async () => {
    await queue(open(), add("a1"));
    const { ops } = makeOps({
      addLine: () => {
        throw new Error("An unexpected response was received from the server.");
      },
    });
    const out = await replayQueue(deps(ops), null);
    expect(out.status).toBe("finished");
    const [left] = await store.list(SCOPE);
    expect(left).toMatchObject({
      key: "a1",
      state: "attention",
      problem: { kind: "refused", code: "internal" },
    });
  });

  it("does nothing, and asks nobody, when nothing is waiting", async () => {
    const { ops, calls } = makeOps();
    const checkSession = vi.fn(async () => "ok" as const);
    expect(await replayQueue(deps(ops, { checkSession }), null)).toEqual({
      status: "finished",
      sent: 0,
    });
    expect(checkSession).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("pauses when the session is gone and keeps the items for the same user", async () => {
    await queue(open(), add("a1"));
    const { ops, calls } = makeOps();
    expect(await replayQueue(deps(ops, {}, "signed_out"), null)).toEqual({
      status: "signed_out",
      sent: 0,
    });
    expect(await replayQueue(deps(ops, {}, "offline"), null)).toEqual({
      status: "offline",
      sent: 0,
    });
    expect(calls).toEqual([]);
    expect(await store.list(SCOPE)).toHaveLength(2);
  });
});

describe("idempotency, action by action (AC 34)", () => {
  it("a draft line that is already gone counts as removed", async () => {
    await queue({
      ...base,
      key: "r1",
      action: "removeLine",
      input: { line_id: "l1" },
      orderRef: orderRefOf.id("o1"),
    });
    const { ops } = makeOps({ removeLine: () => fail("not_found") });
    expect(await replayQueue(deps(ops), null)).toEqual({ status: "finished", sent: 1 });
    expect(await store.list(SCOPE)).toEqual([]);
  });

  it("an order with nothing left to send counts as sent", async () => {
    await queue(send("s1", orderRefOf.id("o1")));
    const { ops, calls } = makeOps({
      orderOfTable: () => ({ ok: true, data: { orderId: "o1", version: 3, drafts: 0 } }),
    });
    expect(await replayQueue(deps(ops), null)).toEqual({ status: "finished", sent: 1 });
    expect(calls).toEqual(["read:tbl"]);
  });

  it("a send reads the version at replay time and retries once on a stale one", async () => {
    await queue(send("s1", orderRefOf.id("o1")));
    let version = 3;
    const sent: unknown[] = [];
    const { ops } = makeOps({
      orderOfTable: () => ({ ok: true, data: { orderId: "o1", version: version++, drafts: 1 } }),
      sendOrder: (input) => {
        sent.push(input);
        return sent.length === 1 ? fail("stale_version") : ok();
      },
    });
    expect((await replayQueue(deps(ops), null)).sent).toBe(1);
    expect(sent).toEqual([
      { order_id: "o1", expected_version: 3 },
      { order_id: "o1", expected_version: 4 },
    ]);
  });

  it("a send for an order that is no longer the table's open order needs attention", async () => {
    await queue(send("s1", orderRefOf.id("o1")));
    const { ops } = makeOps({
      orderOfTable: () => ({ ok: true, data: null }),
    });
    await replayQueue(deps(ops), null);
    expect((await store.list(SCOPE))[0]).toMatchObject({
      state: "attention",
      problem: { kind: "refused", code: "order_not_open" },
    });
  });
});

describe("conflicts (AC 35)", () => {
  it("a refused item goes to Needs attention with the server's message; later items of its order wait, others go on", async () => {
    await queue(
      add("bad", orderRefOf.id("o1")),
      add("later-same-order", orderRefOf.id("o1")),
      add("other-order", orderRefOf.id("o2")),
    );
    const { ops, calls } = makeOps({
      addLine: (input: { client_key: string }) =>
        input.client_key === "bad" ? fail("unavailable_item", "This item is sold out.") : ok(),
    });
    await replayQueue(deps(ops), null);
    expect(calls).toEqual(["add:bad", "add:other-order"]);
    const left = await store.list(SCOPE);
    expect(left.map((i) => [i.key, i.state])).toEqual([
      ["bad", "attention"],
      ["later-same-order", "pending"],
    ]);
    expect(left[0]!.problem).toMatchObject({
      message: "This item is sold out.",
      code: "unavailable_item",
    });
    // a later run still skips the blocked order
    await replayQueue(deps(ops), null);
    expect(calls).toHaveLength(2);
  });

  it("a table opened on another device waits for a choice: nothing is merged on its own", async () => {
    await queue(open(), add("a1"), send("s1"));
    const { ops, calls } = makeOps({
      openOrder: () =>
        fail("table_opened_elsewhere", "This table was opened on another device.", "o-other"),
    });
    await replayQueue(deps(ops), null);
    expect(calls).toEqual(["open:k-open"]);
    const [first, ...rest] = await store.list(SCOPE);
    expect(first).toMatchObject({
      key: "k-open",
      state: "attention",
      problem: { kind: "elsewhere", otherOrderId: "o-other" },
    });
    expect(rest.map((i) => i.state)).toEqual(["pending", "pending"]);
    // a second run changes nothing
    await replayQueue(deps(ops), null);
    expect(calls).toEqual(["open:k-open"]);
  });

  it("'Add to that order' continues on the other order", async () => {
    await queue(open(), add("a1"));
    const elsewhere = makeOps({
      openOrder: () => fail("table_opened_elsewhere", "m", "o-other"),
    });
    await replayQueue(deps(elsewhere.ops), null);
    expect(await addToOtherOrder(store, SCOPE, "k-open")).toBe(true);
    const seen: unknown[] = [];
    const next = makeOps({
      addLine: (input) => {
        seen.push(input);
        return ok();
      },
    });
    expect(await replayQueue(deps(next.ops), null)).toEqual({ status: "finished", sent: 1 });
    expect(seen).toEqual([
      { order_id: "o-other", menu_item_id: "m", quantity: 1, note: null, client_key: "a1" },
    ]);
    expect(next.calls.some((c) => c.startsWith("open"))).toBe(false);
  });

  it("'Discard' drops the open item and its dependants; other orders were not held back", async () => {
    await queue(open(), add("a1"), add("unrelated", orderRefOf.id("o9")));
    const elsewhere = makeOps({ openOrder: () => fail("table_opened_elsewhere", "m", "o-other") });
    await replayQueue(deps(elsewhere.ops), null);
    expect(elsewhere.calls).toEqual(["open:k-open", "add:unrelated"]);
    expect(await discardItem(store, SCOPE, "k-open")).toBe(2);
    const next = makeOps();
    expect(await replayQueue(deps(next.ops), null)).toEqual({ status: "finished", sent: 0 });
    expect(next.calls).toEqual([]);
    expect(await store.list(SCOPE)).toEqual([]);
  });

  it("never replays an item older than 12 hours on its own; Retry sends it", async () => {
    await queue(add("old", orderRefOf.id("o1")), add("after", orderRefOf.id("o1")));
    const { ops, calls } = makeOps();
    const late = () => NOW + MAX_ITEM_AGE_MS;
    await replayQueue(deps(ops, { now: late }), null);
    expect(calls).toEqual([]);
    const items = await store.list(SCOPE);
    expect(items[0]).toMatchObject({
      state: "attention",
      problem: { kind: "old", message: "Older than 12 hours" },
    });
    await retryItem(store, SCOPE, "old", late());
    await replayQueue(deps(ops, { now: late }), null);
    expect(calls).toEqual(["add:old"]);
    // the item behind it is as old, so it now waits in its turn: nothing is dropped
    expect((await store.list(SCOPE)).map((i) => i.key)).toEqual(["after"]);
  });
});

describe("one replayer per device (AC 34)", () => {
  /** A Web Locks stand-in: callers of the same name run one after another. */
  function fakeLocks(): LockLike & { names: string[] } {
    const tails = new Map<string, Promise<unknown>>();
    const names: string[] = [];
    return {
      names,
      request(name, callback) {
        names.push(name);
        const run = (tails.get(name) ?? Promise.resolve()).then(callback);
        tails.set(
          name,
          run.catch(() => undefined),
        );
        return run;
      },
    };
  }

  it("two replayers send each item once and in order", async () => {
    await queue(open(), add("a1"), add("a2"), add("a3"), send("s1"));
    const { ops, calls } = makeOps();
    const locks = fakeLocks();
    const [one, two] = await Promise.all([
      replayQueue(deps(ops), locks),
      replayQueue(deps(ops), locks),
    ]);
    expect(calls).toEqual([
      "open:k-open",
      "add:a1",
      "add:a2",
      "add:a3",
      "read:tbl",
      "send:server-k-open",
    ]);
    expect(one.sent + two.sent).toBe(5);
    expect([one.sent, two.sent].sort()).toEqual([0, 5]);
    expect(locks.names).toEqual(["pos-replay:t1:waiter-a", "pos-replay:t1:waiter-a"]);
  });

  it("without the lock the same two replayers would both send (the lock is what guarantees it)", async () => {
    await queue(add("a1", orderRefOf.id("o1")), add("a2", orderRefOf.id("o1")));
    const { ops, calls } = makeOps();
    await Promise.all([replayQueue(deps(ops), null), replayQueue(deps(ops), null)]);
    expect(calls.length).toBeGreaterThan(2);
  });
});

describe("per-user isolation (AC 32)", () => {
  it("never replays another user's items", async () => {
    await enqueue(store, OTHER, add("theirs", orderRefOf.id("o1")), NOW - 1000);
    await queue(add("mine", orderRefOf.id("o2")));
    const { ops, calls } = makeOps();
    await replayQueue(deps(ops), null);
    expect(calls).toEqual(["add:mine"]);
    expect((await store.list(OTHER)).map((i) => i.key)).toEqual(["theirs"]);
  });

  it("deleting on sign-out removes the signed-out user's items only", async () => {
    await enqueue(store, OTHER, add("theirs", orderRefOf.id("o1")), NOW);
    await queue(add("mine", orderRefOf.id("o2")));
    expect(await store.clear(SCOPE)).toBe(1);
    expect(await store.list(SCOPE)).toEqual([]);
    expect(await store.list(OTHER)).toHaveLength(1);
  });
});

describe("actions are resolved by name from the current bundle (AC 34)", () => {
  it("stores only the action's name, and calls whatever the bundle at replay time provides", async () => {
    await queue(add("a1", orderRefOf.id("o1")));
    const [stored] = await store.list(SCOPE);
    // plain data: it survives a structured clone and holds no function or Server Action id
    expect(JSON.parse(JSON.stringify(stored))).toEqual(stored);
    expect(stored!.action).toBe("addLine");
    expect(JSON.stringify(stored)).not.toMatch(/\$ACTION|[0-9a-f]{40}/);

    // "deploy": the bundle that replays is not the one that queued; its action is what gets called
    const oldBundle = makeOps();
    const newBundle = makeOps();
    await replayQueue(deps(newBundle.ops), null);
    expect(newBundle.calls).toEqual(["add:a1"]);
    expect(oldBundle.calls).toEqual([]);
  });
});
