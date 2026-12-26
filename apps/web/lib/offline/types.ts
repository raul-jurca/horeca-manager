/**
 * The offline order queue (spec 007 AC 30 to 36, ADR 0023). Types shared by the store, the replayer and the screens.
 * Nothing here imports React or a Server Action: the five actions are reached by name (`OfflineOps`).
 */

/** The only actions that are ever queued (AC 31). Everything else needs a connection. */
export const OFFLINE_ACTIONS = [
  "openOrder",
  "addLine",
  "editLine",
  "removeLine",
  "sendOrder",
] as const;
export type OfflineAction = (typeof OFFLINE_ACTIONS)[number];

/** At most this many items per user and restaurant (AC 32). */
export const MAX_QUEUE_ITEMS = 200;
/** An item older than this is never replayed automatically (AC 35). */
export const MAX_ITEM_AGE_MS = 12 * 60 * 60 * 1000;
/** Replay is retried this often while items remain and the device is online (AC 34). */
export const REPLAY_INTERVAL_MS = 15_000;

/** Whose items these are: the queue is stored per restaurant and per user (AC 32). */
export type QueueScope = { tenantId: string; userId: string };

/**
 * Why an item sits in "Needs attention".
 * - `refused`: the server said no (item turned off, order closed, plan, duplicate key, an unexpected error).
 * - `elsewhere`: the table was opened on another device; `otherOrderId` is that order (POS17).
 * - `old`: older than 12 hours, so not sent automatically.
 */
export type QueueProblem = {
  kind: "refused" | "elsewhere" | "old";
  message: string;
  code?: string;
  otherOrderId?: string;
};

/**
 * One queued change. `input` is the validated input of the Server Action, without the slug. An order that does not
 * exist on the server yet is named by the client key of its open item: `order_key` replaces `order_id` until the
 * open item is replayed, which rewrites its dependants to the server id.
 */
export type QueueItem = {
  /** Client key (UUID): the item's identity, and the idempotency key of `openOrder` and `addLine`. */
  key: string;
  tenantId: string;
  userId: string;
  /** Position in the queue, ascending: the replay order. */
  seq: number;
  action: OfflineAction;
  input: Record<string, unknown>;
  tableId: string;
  tableLabel: string;
  /** `id:<uuid>` for an order on the server, `key:<uuid>` for one that its open item has yet to create. */
  orderRef: string;
  createdAt: number;
  /** Set by "Retry" on an old item: the age is counted from here instead. */
  retriedAt?: number;
  attempts: number;
  state: "pending" | "attention";
  problem?: QueueProblem;
};

/** What a caller supplies to `enqueue`; the store adds the scope, the sequence and the bookkeeping. */
export type NewQueueItem = Pick<
  QueueItem,
  "key" | "action" | "input" | "tableId" | "tableLabel" | "orderRef"
>;

/** The data the POS Server Actions answer with; only `ok`, `data.id` and `error` are read here. */
export type OpResult =
  | { ok: true; data: unknown }
  | { ok: false; error: { code: string; message: string; detail?: string } };

/** The five Server Actions, reached by name from the current bundle (AC 34), plus the two reads replay needs. */
export type OfflineOps = {
  openOrder: (slug: string, input: unknown) => Promise<OpResult>;
  addLine: (slug: string, input: unknown) => Promise<OpResult>;
  editLine: (slug: string, input: unknown) => Promise<OpResult>;
  removeLine: (slug: string, input: unknown) => Promise<OpResult>;
  sendOrder: (slug: string, input: unknown) => Promise<OpResult>;
  /** The order of a table with its version and drafts, for a send. `data` is null when the table is gone. */
  orderOfTable: (
    slug: string,
    tableId: string,
  ) => Promise<
    | { ok: true; data: { orderId: string; version: number; drafts: number } | null }
    | { ok: false; error: { code: string; message: string } }
  >;
};

/** Where the queue lives: IndexedDB in the browser, the same interface in tests. Every call is per scope. */
export type QueueStore = {
  list(scope: QueueScope): Promise<QueueItem[]>;
  /** Atomic: refuses when the scope already holds `max` items. */
  add(
    scope: QueueScope,
    item: NewQueueItem,
    now: number,
    max: number,
  ): Promise<{ ok: true; item: QueueItem } | { ok: false; reason: "full" }>;
  put(item: QueueItem): Promise<void>;
  delete(key: string): Promise<void>;
  clear(scope: QueueScope): Promise<number>;
};
