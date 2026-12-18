import type { ReactNode } from "react";
import { cn } from "./cn";
import { AlertIcon, CheckIcon, ClockIcon, ReceiptIcon, UserIcon } from "./icons";

export type BadgeTone = "neutral" | "brand" | "accent" | "success" | "warning" | "danger" | "info";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-surface-sunken text-ink-muted",
  brand: "bg-brand-soft text-brand-ink",
  accent: "bg-accent-soft text-accent-ink",
  success: "bg-success-soft text-success-ink",
  warning: "bg-warning-soft text-warning-ink",
  danger: "bg-danger-soft text-danger-ink",
  info: "bg-info-soft text-info-ink",
};

export function Badge({
  tone = "neutral",
  icon,
  className,
  children,
}: {
  tone?: BadgeTone;
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-pill px-3 py-1 text-label font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

export type TableStatus = "free" | "seated" | "reserved" | "bill" | "attention";
export type OrderStatus = "new" | "preparing" | "ready" | "served" | "cancelled";
export type Status = TableStatus | OrderStatus;

const statusMap: Record<Status, { label: string; tone: BadgeTone; icon: ReactNode }> = {
  free: { label: "Free", tone: "success", icon: <CheckIcon size={14} /> },
  seated: { label: "Seated", tone: "brand", icon: <UserIcon size={14} /> },
  reserved: { label: "Reserved", tone: "info", icon: <ClockIcon size={14} /> },
  bill: { label: "Bill requested", tone: "accent", icon: <ReceiptIcon size={14} /> },
  attention: { label: "Needs attention", tone: "danger", icon: <AlertIcon size={14} /> },
  new: { label: "New", tone: "info", icon: <ClockIcon size={14} /> },
  preparing: { label: "Preparing", tone: "warning", icon: <ClockIcon size={14} /> },
  ready: { label: "Ready", tone: "success", icon: <CheckIcon size={14} /> },
  served: { label: "Served", tone: "neutral", icon: <CheckIcon size={14} /> },
  cancelled: { label: "Cancelled", tone: "danger", icon: <AlertIcon size={14} /> },
};

/** Table/order status: colour + icon + text, so colour is never the only signal. */
export function StatusPill({ status, label }: { status: Status; label?: string }) {
  const s = statusMap[status];
  return (
    <Badge tone={s.tone} icon={s.icon}>
      {label ?? s.label}
    </Badge>
  );
}
