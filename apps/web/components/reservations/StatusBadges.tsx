import type { NotificationStatus, ReservationStatus } from "@repo/shared";
import {
  AlertIcon,
  Badge,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  UserIcon,
  type BadgeTone,
} from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import type { ReactNode } from "react";

const copy = reservationsCopy.staff;

const BOOKING: Record<ReservationStatus, { tone: BadgeTone; icon: ReactNode }> = {
  requested: { tone: "warning", icon: <ClockIcon size={14} /> },
  booked: { tone: "success", icon: <CheckIcon size={14} /> },
  seated: { tone: "brand", icon: <UserIcon size={14} /> },
  cancelled: { tone: "neutral", icon: <CloseIcon size={14} /> },
  declined: { tone: "neutral", icon: <CloseIcon size={14} /> },
  no_show: { tone: "warning", icon: <AlertIcon size={14} /> },
};

const MESSAGE: Record<NotificationStatus, { tone: BadgeTone; icon: ReactNode }> = {
  queued: { tone: "neutral", icon: <ClockIcon size={14} /> },
  sending: { tone: "info", icon: <ClockIcon size={14} /> },
  held: { tone: "warning", icon: <AlertIcon size={14} /> },
  sent: { tone: "success", icon: <CheckIcon size={14} /> },
  failed: { tone: "danger", icon: <AlertIcon size={14} /> },
};

/** A booking's status as an icon plus a word, so colour is never the only signal. */
export function BookingStatus({ status }: { status: ReservationStatus }) {
  const s = BOOKING[status];
  return (
    <Badge tone={s.tone} icon={s.icon}>
      {copy.status[status]}
    </Badge>
  );
}

export function MessageStatus({ status }: { status: NotificationStatus }) {
  const s = MESSAGE[status];
  return (
    <Badge tone={s.tone} icon={s.icon}>
      {copy.messageStatus[status]}
    </Badge>
  );
}
