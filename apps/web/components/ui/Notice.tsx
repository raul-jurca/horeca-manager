import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";
import { AlertIcon, CheckIcon, InfoIcon } from "./icons";

export type NoticeTone = "info" | "success" | "warning" | "danger";

const tones: Record<
  NoticeTone,
  { box: string; label: string; role: "status" | "alert"; icon: typeof InfoIcon }
> = {
  info: {
    box: "border-info bg-info-soft text-info-ink",
    label: "Info",
    role: "status",
    icon: InfoIcon,
  },
  success: {
    box: "border-success bg-success-soft text-success-ink",
    label: "Success",
    role: "status",
    icon: CheckIcon,
  },
  warning: {
    box: "border-warning bg-warning-soft text-warning-ink",
    label: "Warning",
    role: "alert",
    icon: AlertIcon,
  },
  danger: {
    box: "border-danger bg-danger-soft text-danger-ink",
    label: "Error",
    role: "alert",
    icon: AlertIcon,
  },
};

export type NoticeProps = Omit<ComponentProps<"div">, "role" | "title"> & {
  tone?: NoticeTone;
  /** The tone word shown in bold before the text. Defaults to "Info", "Success", "Warning" or "Error". */
  label?: string;
  /** Optional heading line above the text. */
  title?: string;
  /** Optional action, for example a `Button` or a link. */
  action?: ReactNode;
  children?: ReactNode;
};

/**
 * A message box. The tone is carried by an icon and a word as well as the colour. `success` and `info` are polite
 * (`role="status"`); `warning` and `danger` interrupt (`role="alert"`). A live region is announced only when its
 * content changes, so for a form result keep the Notice mounted and change it, or render it on a submit result.
 */
export function Notice({
  tone = "info",
  label,
  title,
  action,
  className,
  children,
  ...rest
}: NoticeProps) {
  const t = tones[tone];
  const ToneIcon = t.icon;
  return (
    <div
      role={t.role}
      className={cn(
        "flex flex-wrap items-start gap-x-3 gap-y-2 rounded-field border p-3 text-body",
        t.box,
        className,
      )}
      {...rest}
    >
      <ToneIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          <span className="font-semibold">{label ?? t.label}</span>
          {title ? <span>: {title}</span> : null}
        </p>
        {children ? <div className="mt-0.5">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
