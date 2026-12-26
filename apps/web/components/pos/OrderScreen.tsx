"use client";

import type { OrderLine, TenantRole } from "@repo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addLine,
  cancelOrder,
  editLine,
  getOrderDetailAction,
  openOrder,
  removeLine,
  sendOrder,
  setBillRequested,
  setGuestCount,
  setLineStatus,
  voidLine,
} from "@/app/r/[tenant]/pos/actions";
import {
  AlertIcon,
  Badge,
  Button,
  CheckIcon,
  EmptyState,
  Modal,
  Notice,
  PendingButton,
  buttonClasses,
  cn,
} from "@/components/ui";
import { pwaCopy } from "@/lib/copy/pwa";
import { deriveTableState, TABLE_STATE_LABELS } from "@/lib/domain/table-state";
import { isNetworkError } from "@/lib/offline/network";
import { applyQueue, isQueuedId, queuedKey } from "@/lib/offline/overlay";
import { orderRefOf } from "@/lib/offline/queue";
import type { NewQueueItem } from "@/lib/offline/types";
import { posError } from "@/lib/pos/errors";
import type { PosActionResult, PosMenuItem, PosOrderDetail } from "@/lib/pos/types";
import { useTenantChannel } from "@/lib/realtime/use-tenant-channel";
import { setMenuItemAvailable } from "@/app/r/[tenant]/pos/bill-actions";
import { MenuPicker } from "./MenuPicker";
import { orderByline } from "@/lib/copy/pos";
import { OpenOrderForm } from "./OpenOrderForm";
import { OrderPanel } from "./OrderPanel";
import { useOffline } from "./offline/OfflineProvider";
import { VoidDialog } from "./VoidDialog";
import { orderControls, roleMayToggleAvailable, roleMayWrite } from "./order-rules";
import { pluralize } from "./table-view";

// After these, the screen is probably out of date: reload so the user sees the real state.
const RELOAD_ON = new Set(["stale_version", "order_not_open", "invalid_transition", "not_found"]);

type Op = (detail: PosOrderDetail) => Promise<PosActionResult<unknown>>;

/**
 * What a write becomes when it goes through the offline queue (spec 007 AC 31): a new queued item, or a change to a queued
 * "add" that has not reached the server (its line has no server id yet), or removing that add.
 */
type Queued =
  | { kind: "enqueue"; item: NewQueueItem }
  | { kind: "patch"; key: string; patch: { quantity?: number; note?: string | null } }
  | { kind: "drop"; key: string };

/**
 * The order screen of one table. The server renders the first detail; every write goes through a
 * Server Action, then the screen reloads the detail (and again on every Realtime change).
 * Writes run one at a time, so a quick second tap never uses a stale order version.
 */
export function OrderScreen({
  slug,
  initial,
  role,
  mapHref,
}: {
  slug: string;
  initial: PosOrderDetail;
  role: TenantRole;
  mapHref: string;
}) {
  const router = useRouter();
  const offline = useOffline();
  const tableId = initial.table.id;
  const [detail, setDetail] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [view, setView] = useState<"menu" | "order">("menu");
  const [voidTarget, setVoidTarget] = useState<OrderLine | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const offlineRef = useRef(offline);
  useEffect(() => {
    offlineRef.current = offline;
  });
  const latest = useRef(initial);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  // Reloads run one after another, so the last one to finish is the newest and `latest` is never
  // left behind by a superseded response. A queued write awaits its own reload.
  const reloads = useRef<Promise<void>>(Promise.resolve());
  const reload = useCallback((): Promise<void> => {
    const load = async () => {
      try {
        const res = await getOrderDetailAction(slug, tableId);
        if (!res.ok) {
          setError(res.error.message);
          return;
        }
        if (res.data === null) {
          setError("This table is no longer available.");
          return;
        }
        latest.current = res.data;
        setDetail(res.data);
        setError(null);
      } catch (e) {
        // The network failing is "offline" (the banner says so), not an error of this screen.
        if (isNetworkError(e)) offlineRef.current.reportNetworkFailure();
        else setError(posError("internal").message);
      }
    };
    const next = reloads.current.then(load);
    reloads.current = next;
    return next;
  }, [slug, tableId]);

  const status = useTenantChannel({
    tenantId: detail.tenantId,
    onChange: reload,
    onSubscribed: reload,
  });

  // A change replay sent: the screen shows the server's data again.
  const replayedAt = offline.replayedAt;
  useEffect(() => {
    if (replayedAt > 0) void reload();
  }, [replayedAt, reload]);

  // The server's detail with this table's queued changes laid over it (spec 007 AC 33).
  const overlay = useMemo(() => applyQueue(detail, offline.items), [detail, offline.items]);

  const applyQueued = useCallback(
    async (q: Queued): Promise<string | null> => {
      if (q.kind === "enqueue") {
        const res = await offline.enqueue(q.item);
        return res.ok ? null : res.message;
      }
      const done =
        q.kind === "patch" ? await offline.patchAdd(q.key, q.patch) : await offline.dropAdd(q.key);
      return done ? null : pwaCopy.offline.busy;
    },
    [offline],
  );

  // Queue a write; resolves to an error message or null. Reloads afterwards either way.
  // `queued` says how the same write goes into the offline queue: used when the device is offline, when changes of this
  // table are already waiting (so order is kept), and when the call fails because the network does.
  const run = useCallback(
    (
      op: Op,
      report = true,
      queued?: (current: ReturnType<typeof applyQueue>) => Queued | null,
    ): Promise<string | null> => {
      setPending((n) => n + 1);
      if (report) setError(null);
      const task = queue.current.then(async (): Promise<string | null> => {
        const fallback = queued?.(applyQueue(latest.current, offline.getItems())) ?? null;
        if (fallback && offline.shouldQueue(tableId)) return applyQueued(fallback);
        try {
          const res = await op(latest.current);
          if (!res.ok) {
            if (RELOAD_ON.has(res.error.code)) await reload();
            return res.error.message;
          }
          await reload();
          return null;
        } catch (e) {
          if (fallback && isNetworkError(e)) {
            offline.reportNetworkFailure();
            return applyQueued(fallback);
          }
          return posError("internal").message;
        }
      });
      queue.current = task;
      return task.then((message) => {
        setPending((n) => n - 1);
        if (message && report) setError(message);
        return message;
      });
    },
    [reload, offline, tableId, applyQueued],
  );

  const { order, lines, table } = overlay.detail;
  const controls = orderControls(role, order, lines);
  const busy = pending > 0;
  const state = deriveTableState(order ? { ...order, lines } : null);

  // The item a queued change is made of. `orderRef` is `id:…`, or `key:…` while the order is only an open item.
  const itemOf = (
    current: ReturnType<typeof applyQueue>,
    key: string,
    action: NewQueueItem["action"],
    input: Record<string, unknown>,
  ): NewQueueItem | null => {
    if (!current.orderRef || !current.detail.order) return null;
    const ref = current.orderRef.startsWith("key:")
      ? { order_key: current.orderRef.slice(4) }
      : { order_id: current.detail.order.id };
    return {
      key,
      action,
      input: action === "editLine" || action === "removeLine" ? input : { ...ref, ...input },
      tableId,
      tableLabel: current.detail.table.label,
      orderRef: current.orderRef,
    };
  };
  const enqueueOf = (item: NewQueueItem | null): Queued | null =>
    item ? { kind: "enqueue", item } : null;

  // Tapping an item adds one; a second tap on the same plain draft raises its quantity.
  const addItem = (item: PosMenuItem) => {
    const key = crypto.randomUUID(); // the same key online and, after a network failure, in the queue
    void run(
      (d) => {
        if (!d.order) return Promise.resolve({ ok: false, error: posError("order_not_open") });
        const same = d.lines.find(
          (l) => l.status === "draft" && l.menu_item_id === item.id && l.note === null,
        );
        if (same && same.quantity < 99) {
          return editLine(slug, { line_id: same.id, quantity: same.quantity + 1, note: null });
        }
        return addLine(slug, {
          order_id: d.order.id,
          menu_item_id: item.id,
          quantity: 1,
          note: null,
          client_key: key,
        });
      },
      true,
      (current) => {
        const same = current.detail.lines.find(
          (l) => l.status === "draft" && l.menu_item_id === item.id && l.note === null,
        );
        if (same && same.quantity < 99) {
          return isQueuedId(same.id)
            ? { kind: "patch", key: queuedKey(same.id), patch: { quantity: same.quantity + 1 } }
            : enqueueOf(
                itemOf(current, crypto.randomUUID(), "editLine", {
                  line_id: same.id,
                  quantity: same.quantity + 1,
                  note: null,
                }),
              );
        }
        return enqueueOf(
          itemOf(current, key, "addLine", { menu_item_id: item.id, quantity: 1, note: null }),
        );
      },
    );
  };

  // Run an action that needs the open order and its current version.
  const onOrder =
    (fn: (orderId: string, version: number) => Promise<PosActionResult<unknown>>): Op =>
    (d) =>
      d.order
        ? fn(d.order.id, d.order.version)
        : Promise.resolve({ ok: false as const, error: posError("order_not_open") });

  // A line the queue has not sent yet has no server id: its quantity and note are changed on its queued "add".
  const editQueued = (
    line: OrderLine,
    next: (cur: OrderLine) => { quantity: number; note: string | null },
  ) =>
    void run(
      (d) => {
        const cur = d.lines.find((l) => l.id === line.id);
        if (!cur) return Promise.resolve({ ok: false, error: posError("not_found") });
        const { quantity, note } = next(cur);
        return editLine(slug, { line_id: cur.id, quantity, note });
      },
      true,
      (current) => {
        const cur = current.detail.lines.find((l) => l.id === line.id);
        if (!cur) return null;
        const values = next(cur);
        return isQueuedId(cur.id)
          ? { kind: "patch", key: queuedKey(cur.id), patch: values }
          : enqueueOf(
              itemOf(current, crypto.randomUUID(), "editLine", { line_id: cur.id, ...values }),
            );
      },
    );

  const handlers = {
    // Values are resolved from the latest detail inside the queued op, so two quick taps add up.
    onQuantity: (line: OrderLine, delta: number) =>
      editQueued(line, (cur) => ({
        quantity: Math.min(99, Math.max(1, cur.quantity + delta)),
        note: cur.note,
      })),
    onNote: (line: OrderLine, note: string | null) =>
      editQueued(line, (cur) => ({ quantity: cur.quantity, note })),
    onRemove: (line: OrderLine) =>
      void run(
        () => removeLine(slug, { line_id: line.id }),
        true,
        (current) =>
          isQueuedId(line.id)
            ? { kind: "drop", key: queuedKey(line.id) }
            : enqueueOf(itemOf(current, crypto.randomUUID(), "removeLine", { line_id: line.id })),
      ),
    onServed: (line: OrderLine) =>
      void run(() => setLineStatus(slug, { line_id: line.id, status: "served" })),
    onVoid: (line: OrderLine) => setVoidTarget(line),
    onSend: () => {
      setSending(true);
      void run(
        onOrder((id, v) => sendOrder(slug, { order_id: id, expected_version: v })),
        true,
        // the version is read when the queue replays it: only the order is named
        (current) => enqueueOf(itemOf(current, crypto.randomUUID(), "sendOrder", {})),
      ).finally(() => setSending(false));
    },
    onToggleBill: () =>
      void run((d) =>
        d.order
          ? setBillRequested(slug, {
              order_id: d.order.id,
              requested: !d.order.bill_requested_at,
              expected_version: d.order.version,
            })
          : Promise.resolve({ ok: false as const, error: posError("order_not_open") }),
      ),
    onCancel: () => setConfirmCancel(true),
    onGuests: (delta: number) =>
      void run((d) =>
        d.order
          ? setGuestCount(slug, {
              order_id: d.order.id,
              guest_count: Math.min(99, Math.max(1, d.order.guest_count + delta)),
              expected_version: d.order.version,
            })
          : Promise.resolve({ ok: false as const, error: posError("order_not_open") }),
      ),
  };

  async function confirmCancelOrder() {
    setCancelling(true);
    let message: string | null;
    try {
      message = await run(
        onOrder((id, v) => cancelOrder(slug, { order_id: id, expected_version: v })),
      );
    } finally {
      setCancelling(false);
    }
    setConfirmCancel(false);
    if (!message) router.push(mapHref);
  }

  // The dialog keeps its own error text; a failed void is not repeated in the page banner.
  const confirmVoid = (line: OrderLine, reason: string) =>
    run(() => voidLine(slug, { line_id: line.id, reason }), false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={mapHref} className={buttonClasses({ variant: "outline", size: "sm" })}>
          <span aria-hidden="true">←</span> Tables
        </Link>
        <h1 className="text-title font-semibold text-ink">Table {table.label}</h1>
        {order ? (
          <span data-testid="order-byline" className="font-mono text-body text-ink-muted tn">
            {overlay.opening
              ? pwaCopy.offline.openingHint
              : orderByline(order.number, detail.openerName)}
          </span>
        ) : null}
        <span className="text-body text-ink-muted">{pluralize(table.seats, "seat")}</span>
        <Badge tone={order ? "brand" : "success"}>
          {overlay.opening ? pwaCopy.offline.opening : TABLE_STATE_LABELS[state]}
        </Badge>
        <div className="ml-auto" role="status">
          {status === "live" ? (
            <Badge tone="success" icon={<CheckIcon size={14} />}>
              Live
            </Badge>
          ) : (
            <Badge tone="warning" icon={<AlertIcon size={14} />}>
              {status === "connecting" ? "Connecting…" : "Offline, reconnecting"}
            </Badge>
          )}
        </div>
      </div>

      {error ? <Notice tone="danger">{error}</Notice> : null}

      {!order ? (
        roleMayWrite(role) ? (
          <OpenOrderForm
            seats={table.seats}
            busy={busy}
            onOpen={(guestCount) => {
              const key = crypto.randomUUID();
              void run(
                async () => {
                  // The key makes a retry after a lost answer return this very order. Another device that opened the
                  // table first (POS17) is not a conflict online: the table's open order is joined, as before.
                  const res = await openOrder(slug, {
                    table_id: tableId,
                    guest_count: guestCount,
                    client_key: key,
                  });
                  if (!res.ok && res.error.code === "table_opened_elsewhere")
                    return openOrder(slug, { table_id: tableId, guest_count: guestCount });
                  return res;
                },
                true,
                () => ({
                  kind: "enqueue",
                  item: {
                    key,
                    action: "openOrder",
                    input: { table_id: tableId, guest_count: guestCount },
                    tableId,
                    tableLabel: table.label,
                    orderRef: orderRefOf.key(key),
                  },
                }),
              );
            }}
          />
        ) : (
          <EmptyState
            title="No open order on this table."
            text="Your role can view orders but not open them."
            as="p"
          />
        )
      ) : (
        <>
          <div role="group" aria-label="Show" className="flex gap-2 lg:hidden">
            {(["menu", "order"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn(
                  "inline-flex min-h-11 flex-1 items-center justify-center rounded-pill border px-4 text-body font-medium focus-ring",
                  view === v
                    ? "border-ink bg-ink text-canvas"
                    : "border-line-strong bg-surface text-ink",
                )}
              >
                {v === "menu"
                  ? "Menu"
                  : `Order (${lines.filter((l) => l.status !== "voided").length})`}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <div className={cn(view === "menu" ? "block" : "hidden", "lg:block")}>
              <MenuPicker
                menu={overlay.detail.menu}
                format={overlay.detail.format}
                readOnly={!controls.canWrite}
                onAdd={addItem}
                canToggleAvailable={roleMayToggleAvailable(role) && offline.online}
                busy={busy}
                onToggleAvailable={(item) =>
                  void run(() =>
                    setMenuItemAvailable(slug, { item_id: item.id, available: !item.available }),
                  )
                }
              />
            </div>
            <div
              className={cn(
                view === "order" ? "block" : "hidden",
                "lg:sticky lg:top-4 lg:block lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto",
              )}
            >
              <OrderPanel
                order={order}
                lines={lines}
                format={overlay.detail.format}
                role={role}
                busy={busy}
                sending={sending}
                handlers={handlers}
                offline={!offline.online}
                pendingLineIds={overlay.pendingLineIds}
                sendQueued={overlay.sendQueued}
                billHref={`${mapHref}/tables/${tableId}/bill`}
              />
            </div>
          </div>
        </>
      )}

      <VoidDialog line={voidTarget} onClose={() => setVoidTarget(null)} onConfirm={confirmVoid} />
      <Modal
        open={confirmCancel && order !== null}
        onClose={() => setConfirmCancel(false)}
        title="Cancel order"
      >
        <p className="mb-4 text-body text-ink-muted">
          The draft items are discarded and the table becomes free.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirmCancel(false)}>
            Keep order
          </Button>
          <PendingButton
            variant="danger"
            pending={cancelling}
            pendingLabel="Cancelling…"
            disabled={busy}
            onClick={() => void confirmCancelOrder()}
          >
            Cancel order
          </PendingButton>
        </div>
      </Modal>
    </div>
  );
}
