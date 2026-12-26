import { isNetworkError } from "./network";
import { isOld, rewriteDependents } from "./queue";
import type {
  OfflineOps,
  OpResult,
  QueueItem,
  QueueProblem,
  QueueScope,
  QueueStore,
} from "./types";

/**
 * Replay of the offline queue (spec 007 AC 34 and 35, ADR 0023). Pure over its dependencies: the store, the five
 * actions (by name), the clock and a session check are all passed in.
 */

export type SessionState = "ok" | "signed_out" | "offline";

export type ReplayDeps = {
  store: QueueStore;
  scope: QueueScope;
  slug: string;
  /** The Server Actions of the current bundle, looked up by `item.action`. Never a stored action id. */
  ops: OfflineOps;
  now: () => number;
  /** Is the same user still signed in? Called once per run, before the first item. */
  checkSession: () => Promise<SessionState>;
};

/** `navigator.locks` or a stand-in: only `request(name, callback)` is used. */
export type LockLike = { request<T>(name: string, callback: () => Promise<T>): Promise<T> };

export type ReplayOutcome = {
  /** `finished`: every item that could be tried was tried (some may now need attention). */
  status: "finished" | "offline" | "signed_out";
  /** Items that reached the server (or were already there) in this run. */
  sent: number;
};

export const replayLockName = (scope: QueueScope) => `pos-replay:${scope.tenantId}:${scope.userId}`;

type Step =
  | { kind: "done"; serverOrderId?: string }
  | { kind: "offline" }
  | { kind: "attention"; problem: QueueProblem };

const refused = (e: { code: string; message: string }): Step => ({
  kind: "attention",
  problem: { kind: "refused", message: e.message, code: e.code },
});

const idOf = (data: unknown): string | null => {
  const id = (data as { id?: unknown } | null)?.id;
  return typeof id === "string" ? id : null;
};

/** One action call; a rejected call is the network failing (offline) or the server crashing (attention). */
async function call(fn: () => Promise<OpResult>): Promise<OpResult | "offline"> {
  try {
    return await fn();
  } catch (e) {
    if (isNetworkError(e)) return "offline";
    return {
      ok: false,
      error: { code: "internal", message: "The server could not process this change." },
    };
  }
}

async function runItem(item: QueueItem, deps: ReplayDeps): Promise<Step> {
  const { ops, slug } = deps;
  const input = item.input;

  if (item.action === "openOrder") {
    // The key makes a replay safe: the same key returns the same order, another open order on the table is POS17.
    const res = await call(() => ops.openOrder(slug, { ...input, client_key: item.key }));
    if (res === "offline") return { kind: "offline" };
    if (res.ok) {
      const id = idOf(res.data);
      return id
        ? { kind: "done", serverOrderId: id }
        : refused({ code: "internal", message: "The server did not return the order." });
    }
    if (res.error.code === "table_opened_elsewhere") {
      return {
        kind: "attention",
        problem: {
          kind: "elsewhere",
          message: res.error.message,
          code: res.error.code,
          otherOrderId: res.error.detail,
        },
      };
    }
    return refused(res.error);
  }

  if (typeof input.order_key === "string") {
    // Its open item is earlier in the queue and would have rewritten this one: reaching here means it did not.
    return refused({
      code: "internal",
      message: "The order this change belongs to was not opened.",
    });
  }

  if (item.action === "addLine") {
    const res = await call(() => ops.addLine(slug, { ...input, client_key: item.key }));
    if (res === "offline") return { kind: "offline" };
    return res.ok ? { kind: "done" } : refused(res.error);
  }

  if (item.action === "editLine") {
    // Absolute values: a replay sets the same value again.
    const res = await call(() => ops.editLine(slug, input));
    if (res === "offline") return { kind: "offline" };
    return res.ok ? { kind: "done" } : refused(res.error);
  }

  if (item.action === "removeLine") {
    const res = await call(() => ops.removeLine(slug, input));
    if (res === "offline") return { kind: "offline" };
    // A draft line that is already gone counts as done.
    if (res.ok || res.error.code === "not_found") return { kind: "done" };
    return refused(res.error);
  }

  // sendOrder: the version is read now, so the item never carries a stale one.
  for (let attempt = 0; attempt < 2; attempt++) {
    let read: Awaited<ReturnType<OfflineOps["orderOfTable"]>>;
    try {
      read = await ops.orderOfTable(slug, item.tableId);
    } catch (e) {
      return isNetworkError(e)
        ? { kind: "offline" }
        : refused({ code: "internal", message: "The server could not process this change." });
    }
    if (!read.ok) return refused(read.error);
    const current = read.data;
    if (!current || current.orderId !== input.order_id) {
      return refused({
        code: "order_not_open",
        message: "This order is already closed or cancelled.",
      });
    }
    // An order with nothing left to send counts as done.
    if (current.drafts === 0) return { kind: "done" };
    const res = await call(() =>
      ops.sendOrder(slug, { order_id: current.orderId, expected_version: current.version }),
    );
    if (res === "offline") return { kind: "offline" };
    if (res.ok) return { kind: "done" };
    if (res.error.code === "stale_version" && attempt === 0) continue;
    if (res.error.code === "invalid_transition" && res.error.detail === "no_drafts")
      return { kind: "done" };
    return refused(res.error);
  }
  return refused({ code: "stale_version", message: "This order changed, refreshed." });
}

async function replayLocked(deps: ReplayDeps): Promise<ReplayOutcome> {
  const { store, scope, now } = deps;
  let items = await store.list(scope);
  if (!items.some((i) => i.state === "pending")) return { status: "finished", sent: 0 };
  const session = await deps.checkSession();
  if (session !== "ok") return { status: session, sent: 0 };

  let sent = 0;
  // Orders with an item in "Needs attention": their later items wait, other orders go on (AC 35).
  const blocked = new Set<string>();
  for (const item of items) {
    if (item.state === "attention") blocked.add(item.orderRef);
  }
  for (let at = 0; at < items.length; at++) {
    const item = items[at]!;
    if (item.state !== "pending") continue;
    if (blocked.has(item.orderRef)) continue;
    // An item older than 12 hours is never sent on its own; it waits for the waiter's Retry.
    if (isOld(item, now())) {
      item.state = "attention";
      item.problem = { kind: "old", message: "Older than 12 hours" };
      await store.put(item);
      blocked.add(item.orderRef);
      continue;
    }
    const step = await runItem(item, deps);
    if (step.kind === "offline") return { status: "offline", sent };
    if (step.kind === "attention") {
      item.state = "attention";
      item.problem = step.problem;
      item.attempts += 1;
      await store.put(item);
      blocked.add(item.orderRef);
      continue;
    }
    if (item.action === "openOrder" && step.serverOrderId) {
      // Dependants first, then the open item: a crash in between replays the open item with the same key.
      // Read again: an item queued while this one was being sent (another add to the same new order) must be mapped too.
      await rewriteDependents(store, await store.list(scope), item.key, step.serverOrderId);
    }
    await store.delete(item.key);
    sent += 1;
    if (item.action === "openOrder") {
      // Continue on the rewritten items. Everything before this point is done, in "Needs attention" (and then blocked)
      // or skipped, so starting again from the top of the fresh list repeats nothing.
      items = await store.list(scope);
      at = -1;
    }
  }
  return { status: "finished", sent };
}

/**
 * Send every pending item in creation order, one at a time, under the device's Web Lock so two POS tabs of the
 * same user never replay at once (AC 34). A second caller waits for the lock, then finds nothing left to send.
 * `locks` is null where the Web Locks API is missing; the run then goes ahead unguarded.
 */
export function replayQueue(deps: ReplayDeps, locks: LockLike | null): Promise<ReplayOutcome> {
  if (!locks) return replayLocked(deps);
  return locks.request(replayLockName(deps.scope), () => replayLocked(deps));
}
