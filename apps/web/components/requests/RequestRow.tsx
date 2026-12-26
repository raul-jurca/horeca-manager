import Link from "next/link";
import type { ReactNode } from "react";
import type { InboxRequest, TenantMoneyFormat } from "@repo/shared";
import {
  BellIcon,
  Badge,
  buttonClasses,
  CheckIcon,
  PendingButton,
  UserIcon,
  cn,
} from "@/components/ui";
import { ageText, requestsCopy } from "@/lib/copy/requests";
import type { InboxItem } from "@/lib/domain/requests/inbox";
import { formatMoney } from "@/lib/format/money";

const copy = requestsCopy.row;
const actions = requestsCopy.actions;

export type RowAction = "take" | "handoff" | "done" | "serve" | "openBill";

/**
 * One row of the inbox (spec 008 AC 18, 19): the table as a large tile, what it is, how long ago, who has it, and
 * the actions the role may take on it. Every button is at least 44 px; state is a word and an icon, never colour alone.
 */
export function RequestRow({
  item,
  nowMs,
  userId,
  format,
  tablesHref,
  handedToName,
  pending,
  disabled,
  focused,
  onAction,
}: {
  item: InboxItem;
  nowMs: number;
  userId: string;
  format: TenantMoneyFormat;
  /** Base URL of the order screens, e.g. `/r/bistro/pos/tables`. */
  tablesHref: string;
  /** Display name of whoever an open request was handed to, when it is not me. */
  handedToName: string | null;
  /** The action running on this row, if any. */
  pending: RowAction | null;
  /** Another write is running: every button waits. */
  disabled: boolean;
  focused: boolean;
  onAction: (action: RowAction, item: InboxItem) => void;
}) {
  const tableId = item.type === "request" ? item.request.table_id : item.order.table_id;
  const label = item.type === "request" ? item.request.table_label : item.order.table_label;
  const orderHref = `${tablesHref}/${tableId}`;

  const button = (
    action: RowAction,
    text: string,
    pendingText: string,
    variant: "primary" | "outline",
  ) => (
    <PendingButton
      key={action}
      size="sm"
      variant={variant}
      pending={pending === action}
      pendingLabel={pendingText}
      disabled={disabled}
      aria-label={actions.forTable(text, label)}
      onClick={() => onAction(action, item)}
    >
      {text}
    </PendingButton>
  );

  let title: string;
  let detail: string | null = null;
  let status: ReactNode;
  let buttons: ReactNode[];

  if (item.type === "ready") {
    const o = item.order;
    title = copy.readyTitle(label);
    detail = [
      copy.readySince(ageText(nowMs - Date.parse(o.ready_since))),
      copy.orderNumber(o.order_number),
      copy.summary(o.summary.lines, o.summary.more),
    ]
      .filter(Boolean)
      .join(" · ");
    status = (
      <Badge tone="success" icon={<CheckIcon size={14} />}>
        {copy.statusReady}
      </Badge>
    );
    buttons = [
      button("serve", actions.served, actions.working, "primary"),
      <Link
        key="order"
        href={orderHref}
        aria-label={actions.forTable(actions.openOrder, label)}
        className={buttonClasses({ variant: "outline", size: "sm" })}
      >
        {actions.openOrder}
      </Link>,
    ];
  } else {
    const r = item.request;
    title = requestTitle(r);
    detail = [ageText(nowMs - Date.parse(r.created_at)), billDetail(r, format)]
      .filter(Boolean)
      .join(" · ");
    const mine = r.taken_by === userId;
    status =
      r.status === "taken" ? (
        <Badge tone="info" icon={<UserIcon size={14} />}>
          {r.taken_by_name
            ? mine
              ? copy.takenByYou
              : copy.takenBy(r.taken_by_name)
            : copy.statusTaken}
        </Badge>
      ) : (
        <Badge tone="warning" icon={<BellIcon size={14} />}>
          {r.assigned_to
            ? r.assigned_to === userId
              ? copy.handedToYou
              : handedToName
                ? copy.handedTo(handedToName)
                : copy.statusOpen
            : copy.statusOpen}
        </Badge>
      );
    // Taken by someone else: only Done (any waiter may finish it; the log records who). Otherwise take or open the
    // bill, hand off, and Done.
    const canHandOff = r.status === "open" || mine;
    buttons = [];
    if (r.kind === "bill") {
      buttons.push(
        button("openBill", actions.openBill, actions.working, "primary"),
        ...(canHandOff ? [button("handoff", actions.handOff, actions.working, "outline")] : []),
        button("done", actions.done, actions.working, "outline"),
      );
    } else if (r.status === "open") {
      buttons.push(
        button("take", actions.take, actions.working, "primary"),
        button("handoff", actions.handOff, actions.working, "outline"),
      );
    } else if (mine) {
      buttons.push(
        button("done", actions.done, actions.working, "primary"),
        button("handoff", actions.handOff, actions.working, "outline"),
      );
    } else {
      buttons.push(button("done", actions.done, actions.working, "primary"));
    }
  }

  return (
    <li
      data-testid="request-row"
      data-key={item.key}
      data-kind={item.type === "ready" ? "ready" : item.request.kind}
      data-table-id={tableId}
      data-status={item.type === "ready" ? "ready" : item.request.status}
      className={cn(
        "flex scroll-mt-24 flex-wrap items-center gap-x-4 gap-y-3 rounded-card border bg-surface p-4",
        focused ? "border-brand shadow-selected" : "border-line",
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-14 shrink-0 items-center justify-center rounded-md bg-surface-sunken px-1"
      >
        <span className="tn max-w-full truncate font-serif text-3xl leading-none text-ink">
          {label}
        </span>
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-heading font-semibold text-ink">{title}</h3>
          {status}
        </div>
        {detail ? <p className="tn text-body-sm text-ink-muted">{detail}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">{buttons}</div>
    </li>
  );
}

function requestTitle(r: InboxRequest): string {
  if (r.kind === "call") return copy.callTitle(r.table_label);
  if (r.kind === "bill") return copy.billTitle(r.table_label);
  return copy.extrasTitle(r.table_label, r.extras);
}

/** "186,00 lei · card, one bill": the order total and how the table pays (a bill request only). */
function billDetail(r: InboxRequest, format: TenantMoneyFormat): string | null {
  if (r.kind !== "bill") return null;
  const total =
    r.order_total_minor === null
      ? null
      : formatMoney(r.order_total_minor, format, r.currency ?? undefined);
  return [total, copy.payment(r.payment, r.separate)].filter(Boolean).join(" · ") || null;
}
