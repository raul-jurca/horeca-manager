"use client";

import type { OrderLine, TenantMoneyFormat, TenantRole } from "@repo/shared";
import { useId } from "react";
import { Badge, Button, CheckIcon, ClockIcon, cn, type BadgeTone } from "@/components/ui";
import { pwaCopy } from "@/lib/copy/pwa";
import { formatMoney } from "@/lib/format/money";
import { allowedActions } from "@/lib/domain/line-status";
import { LINE_STATUS_LABELS } from "./order-rules";

const STATUS_TONES: Record<OrderLine["status"], BadgeTone> = {
  draft: "neutral",
  sent: "info",
  preparing: "warning",
  ready: "success",
  served: "neutral",
  voided: "danger",
};

/** The id of the one visible "Needs a connection" hint of the order panel, which disabled controls point at. */
export const NEEDS_CONNECTION_ID = "needs-connection-hint";

export type OrderLineHandlers = {
  /** `delta` is +1 or -1; the screen resolves it against the latest line. */
  onQuantity: (line: OrderLine, delta: number) => void;
  onNote: (line: OrderLine, note: string | null) => void;
  onRemove: (line: OrderLine) => void;
  onServed: (line: OrderLine) => void;
  onVoid: (line: OrderLine) => void;
};

/**
 * One line of the order. The controls shown come from `allowedActions(line, role)`: draft lines
 * can be edited or removed, live lines marked served, and owners and managers can void them.
 * The status is always text (a badge with an icon for Ready), never colour alone.
 */
export function OrderLineRow({
  line,
  format,
  role,
  orderOpen,
  handlers,
  pending = false,
  offline = false,
}: {
  line: OrderLine;
  format: TenantMoneyFormat;
  role: TenantRole;
  orderOpen: boolean;
  handlers: OrderLineHandlers;
  /** The line (or a change to it) is only in the offline queue (spec 007 AC 33): "Not sent". */
  pending?: boolean;
  /** The device is offline: Served and Void need a connection. */
  offline?: boolean;
}) {
  const noteId = useId();
  const actions = orderOpen ? allowedActions(line, role) : [];
  const voided = line.status === "voided";
  const editable = actions.includes("edit");
  return (
    <li
      className={cn(
        "flex flex-col gap-2 border-b border-line py-3 last:border-b-0",
        voided && "text-ink-muted",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={cn("text-body font-medium", voided && "line-through")}>
            <span className="tn">{line.quantity} ×</span> {line.name}
          </p>
          <p className={cn("tn font-mono text-body-sm text-ink-muted", voided && "line-through")}>
            {formatMoney(line.unit_price_minor * line.quantity, format, line.currency)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {pending ? (
            <Badge tone="warning" icon={<ClockIcon size={14} />}>
              {pwaCopy.offline.notSent}
            </Badge>
          ) : null}
          <Badge
            tone={STATUS_TONES[line.status]}
            icon={
              line.status === "ready" ? (
                <CheckIcon size={14} />
              ) : line.status === "preparing" ? (
                <ClockIcon size={14} />
              ) : undefined
            }
          >
            {LINE_STATUS_LABELS[line.status]}
          </Badge>
        </div>
      </div>

      {voided && line.void_reason ? (
        <p className="text-body-sm">Reason: {line.void_reason}</p>
      ) : null}

      {editable ? (
        <div className="flex flex-wrap items-end gap-2">
          <div
            role="group"
            aria-label={`Quantity of ${line.name}`}
            className="flex items-center gap-1"
          >
            <Button
              variant="outline"
              size="icon"
              aria-label={`Decrease quantity of ${line.name}`}
              disabled={line.quantity <= 1}
              onClick={() => handlers.onQuantity(line, -1)}
            >
              −
            </Button>
            <span className="tn min-w-8 text-center text-body font-medium" aria-live="polite">
              {line.quantity}
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label={`Increase quantity of ${line.name}`}
              disabled={line.quantity >= 99}
              onClick={() => handlers.onQuantity(line, 1)}
            >
              +
            </Button>
          </div>
          <div className="min-w-32 flex-1">
            <label htmlFor={noteId} className="sr-only">
              Note for {line.name}
            </label>
            <input
              id={noteId}
              key={line.note ?? ""}
              type="text"
              maxLength={140}
              defaultValue={line.note ?? ""}
              placeholder="Add a note"
              onBlur={(e) => {
                const next = e.currentTarget.value.trim();
                if (next !== (line.note ?? "")) handlers.onNote(line, next === "" ? null : next);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className="min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-ink-subtle focus-ring [--focus-gap:var(--hm-surface)]"
            />
          </div>
          <Button variant="ghost" size="sm" onClick={() => handlers.onRemove(line)}>
            Remove
          </Button>
        </div>
      ) : line.note ? (
        <p className={cn("text-body-sm", voided && "line-through")}>Note: {line.note}</p>
      ) : null}

      {actions.includes("served") || actions.includes("void") ? (
        <div className="flex flex-wrap gap-2">
          {actions.includes("served") ? (
            <Button
              variant="outline"
              size="sm"
              disabled={offline}
              aria-describedby={offline ? NEEDS_CONNECTION_ID : undefined}
              onClick={() => handlers.onServed(line)}
            >
              Served
            </Button>
          ) : null}
          {actions.includes("void") ? (
            <Button
              variant="outline"
              size="sm"
              disabled={offline}
              aria-describedby={offline ? NEEDS_CONNECTION_ID : undefined}
              onClick={() => handlers.onVoid(line)}
            >
              Void
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
