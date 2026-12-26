"use client";

import type { OrderLine, TenantRole } from "@repo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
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
import { deriveTableState, TABLE_STATE_LABELS } from "@/lib/domain/table-state";
import { posError } from "@/lib/pos/errors";
import type { PosActionResult, PosMenuItem, PosOrderDetail } from "@/lib/pos/types";
import { useTenantChannel } from "@/lib/realtime/use-tenant-channel";
import { setMenuItemAvailable } from "@/app/r/[tenant]/pos/bill-actions";
import { MenuPicker } from "./MenuPicker";
import { orderByline } from "@/lib/copy/pos";
import { OpenOrderForm } from "./OpenOrderForm";
import { OrderPanel } from "./OrderPanel";
import { VoidDialog } from "./VoidDialog";
import { orderControls, roleMayToggleAvailable, roleMayWrite } from "./order-rules";
import { pluralize } from "./table-view";

// After these, the screen is probably out of date: reload so the user sees the real state.
const RELOAD_ON = new Set(["stale_version", "order_not_open", "invalid_transition", "not_found"]);

type Op = (detail: PosOrderDetail) => Promise<PosActionResult<unknown>>;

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
  const tableId = initial.table.id;
  const [detail, setDetail] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [view, setView] = useState<"menu" | "order">("menu");
  const [voidTarget, setVoidTarget] = useState<OrderLine | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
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
      } catch {
        setError(posError("internal").message);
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

  // Queue a write; resolves to an error message or null. Reloads afterwards either way.
  const run = useCallback(
    (op: Op, report = true): Promise<string | null> => {
      setPending((n) => n + 1);
      if (report) setError(null);
      const task = queue.current.then(async (): Promise<string | null> => {
        try {
          const res = await op(latest.current);
          if (!res.ok) {
            if (RELOAD_ON.has(res.error.code)) await reload();
            return res.error.message;
          }
          await reload();
          return null;
        } catch {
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
    [reload],
  );

  const { order, lines, table } = detail;
  const controls = orderControls(role, order, lines);
  const busy = pending > 0;
  const state = deriveTableState(order ? { ...order, lines } : null);

  // Tapping an item adds one; a second tap on the same plain draft raises its quantity.
  const addItem = (item: PosMenuItem) =>
    void run((d) => {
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
        client_key: crypto.randomUUID(),
      });
    });

  // Run an action that needs the open order and its current version.
  const onOrder =
    (fn: (orderId: string, version: number) => Promise<PosActionResult<unknown>>): Op =>
    (d) =>
      d.order
        ? fn(d.order.id, d.order.version)
        : Promise.resolve({ ok: false as const, error: posError("order_not_open") });

  const handlers = {
    // Values are resolved from the latest detail inside the queued op, so two quick taps add up.
    onQuantity: (line: OrderLine, delta: number) =>
      void run((d) => {
        const cur = d.lines.find((l) => l.id === line.id);
        if (!cur) return Promise.resolve({ ok: false, error: posError("not_found") });
        const quantity = Math.min(99, Math.max(1, cur.quantity + delta));
        return editLine(slug, { line_id: cur.id, quantity, note: cur.note });
      }),
    onNote: (line: OrderLine, note: string | null) =>
      void run((d) => {
        const cur = d.lines.find((l) => l.id === line.id);
        if (!cur) return Promise.resolve({ ok: false, error: posError("not_found") });
        return editLine(slug, { line_id: cur.id, quantity: cur.quantity, note });
      }),
    onRemove: (line: OrderLine) => void run(() => removeLine(slug, { line_id: line.id })),
    onServed: (line: OrderLine) =>
      void run(() => setLineStatus(slug, { line_id: line.id, status: "served" })),
    onVoid: (line: OrderLine) => setVoidTarget(line),
    onSend: () => {
      setSending(true);
      void run(onOrder((id, v) => sendOrder(slug, { order_id: id, expected_version: v }))).finally(
        () => setSending(false),
      );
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
            {orderByline(order.number, detail.openerName)}
          </span>
        ) : null}
        <span className="text-body text-ink-muted">{pluralize(table.seats, "seat")}</span>
        <Badge tone={order ? "brand" : "success"}>{TABLE_STATE_LABELS[state]}</Badge>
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
            onOpen={(guestCount) =>
              void run(() => openOrder(slug, { table_id: tableId, guest_count: guestCount }))
            }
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
                menu={detail.menu}
                format={detail.format}
                readOnly={!controls.canWrite}
                onAdd={addItem}
                canToggleAvailable={roleMayToggleAvailable(role)}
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
                format={detail.format}
                role={role}
                busy={busy}
                sending={sending}
                handlers={handlers}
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
