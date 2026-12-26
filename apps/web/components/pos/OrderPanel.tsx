"use client";

import type { Order, OrderLine, TenantMoneyFormat, TenantRole } from "@repo/shared";
import Link from "next/link";
import {
  Badge,
  Button,
  EmptyState,
  Notice,
  PendingButton,
  ClockIcon,
  ReceiptIcon,
  UserIcon,
  buttonClasses,
} from "@/components/ui";
import { BILL_COPY } from "@/lib/copy/pos";
import { pwaCopy } from "@/lib/copy/pwa";
import { NEEDS_CONNECTION_ID, OrderLineRow, type OrderLineHandlers } from "./OrderLineRow";
import { orderControls } from "./order-rules";
import { pluralize } from "./table-view";

export type OrderPanelHandlers = OrderLineHandlers & {
  onSend: () => void;
  onToggleBill: () => void;
  onCancel: () => void;
  /** `delta` is +1 or -1; the screen resolves it against the latest order. */
  onGuests: (delta: number) => void;
};

/**
 * The right-hand side of the order screen: guests, the lines, and the order actions. "Send" is
 * the single brand-filled button. A host sees the lines and no write controls.
 */
export function OrderPanel({
  order,
  lines,
  format,
  role,
  busy,
  sending = false,
  handlers,
  billHref,
  offline = false,
  pendingLineIds,
  sendQueued = false,
}: {
  order: Order;
  lines: OrderLine[];
  format: TenantMoneyFormat;
  role: TenantRole;
  busy: boolean;
  /** "Send" is the write in flight: it shows its pending label. */
  sending?: boolean;
  handlers: OrderPanelHandlers;
  /** The bill screen of this order; every role may open it (a host reads it only). */
  billHref?: string;
  /** The device is offline (spec 007 AC 31): only lines and Send work; the rest says "Needs a connection". */
  offline?: boolean;
  /** Lines with a change that is only in the offline queue: "Not sent". */
  pendingLineIds?: ReadonlySet<string>;
  /** A send is queued: the drafts are not at the kitchen yet. */
  sendQueued?: boolean;
}) {
  const c = orderControls(role, order, lines);
  const hint = offline ? NEEDS_CONNECTION_ID : undefined;
  return (
    <section
      aria-label="Order"
      className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge icon={<UserIcon size={14} />}>Guests</Badge>
          {c.canWrite ? (
            <div role="group" aria-label="Guest count" className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                aria-label="Fewer guests"
                aria-describedby={hint}
                disabled={offline || order.guest_count <= 1}
                onClick={() => handlers.onGuests(-1)}
              >
                −
              </Button>
              <span className="tn min-w-8 text-center text-body font-medium">
                {order.guest_count}
              </span>
              <Button
                variant="outline"
                size="icon"
                aria-label="More guests"
                aria-describedby={hint}
                disabled={offline || order.guest_count >= 99}
                onClick={() => handlers.onGuests(1)}
              >
                +
              </Button>
            </div>
          ) : (
            <span className="tn text-body font-medium">{order.guest_count}</span>
          )}
        </div>
        {c.billRequested ? (
          <Badge tone="accent" icon={<ReceiptIcon size={14} />}>
            Bill requested
          </Badge>
        ) : null}
      </div>

      {offline && c.canWrite ? (
        <p id={NEEDS_CONNECTION_ID} className="text-body-sm text-ink-muted">
          {pwaCopy.offline.needsConnection}: bill, guests, cancel, served and void.
        </p>
      ) : null}

      {c.roleReadOnly ? (
        <Notice tone="info">View only. Your role cannot change orders.</Notice>
      ) : null}

      {lines.length === 0 ? (
        <EmptyState
          title="No items yet."
          text="Tap an item on the menu to add it."
          as="p"
          compact
        />
      ) : (
        <ul aria-label="Order lines">
          {lines.map((line) => (
            <OrderLineRow
              key={line.id}
              line={line}
              format={format}
              role={role}
              orderOpen={order.status === "open"}
              handlers={handlers}
              pending={pendingLineIds?.has(line.id) ?? false}
              offline={offline}
            />
          ))}
        </ul>
      )}

      {billHref && order.status === "open" ? (
        offline ? (
          <Button variant="outline" size="md" disabled aria-describedby={hint}>
            <ReceiptIcon size={18} /> {BILL_COPY.openBill}
          </Button>
        ) : (
          <Link href={billHref} className={buttonClasses({ variant: "outline", size: "md" })}>
            <ReceiptIcon size={18} /> {BILL_COPY.openBill}
          </Link>
        )
      ) : null}

      {c.canWrite ? (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          {c.draftCount > 0 ? (
            <p className="tn text-body-sm text-ink-muted">
              {pluralize(c.draftCount, "item")} not sent yet
            </p>
          ) : null}
          {sendQueued ? (
            <p>
              <Badge tone="warning" icon={<ClockIcon size={14} />}>
                {pwaCopy.offline.notSentToKitchen}
              </Badge>
            </p>
          ) : null}
          <PendingButton
            size="lg"
            pending={sending}
            pendingLabel="Sending…"
            disabled={!c.canSend || busy || sendQueued}
            onClick={handlers.onSend}
          >
            Send
          </PendingButton>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy || offline}
              aria-describedby={hint}
              onClick={handlers.onToggleBill}
            >
              {c.billRequested ? "Undo bill request" : "Bill requested"}
            </Button>
            {c.canCancel ? (
              <Button
                variant="outline"
                size="sm"
                disabled={offline}
                aria-describedby={hint}
                onClick={handlers.onCancel}
              >
                Cancel order
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
