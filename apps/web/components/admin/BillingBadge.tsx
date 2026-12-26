import type { BillingState } from "@repo/shared";
import { billingBadge } from "@/lib/domain/billing/billing";
import { AlertIcon, Badge, CheckIcon, ClockIcon, InfoIcon, type BadgeTone } from "@/components/ui";

const ICON = {
  complimentary: <CheckIcon size={14} aria-hidden="true" />,
  not_set: <InfoIcon size={14} aria-hidden="true" />,
  overdue: <AlertIcon size={14} aria-hidden="true" />,
  due_soon: <ClockIcon size={14} aria-hidden="true" />,
  ok: null,
} as const;

const TONE = {
  neutral: "neutral",
  info: "info",
  warning: "warning",
  danger: "danger",
  success: "success",
} as const satisfies Record<string, BadgeTone>;

/**
 * The billing state as a pill with a word and an icon, never colour alone (spec 009 amendment 3, AC 4). Renders
 * nothing for `ok`: only the date shows then.
 */
export function BillingBadge({ state, days }: { state: BillingState; days: number | null }) {
  const badge = billingBadge(state, days);
  if (!badge) return null;
  return (
    <Badge tone={TONE[badge.tone]} icon={ICON[state]}>
      {badge.label}
    </Badge>
  );
}
