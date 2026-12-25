import type { ReactNode } from "react";
import type { ManageNavEntry } from "@/lib/domain/manage-nav";
import {
  CalendarIcon,
  ClockIcon,
  ListIcon,
  GridIcon,
  QueueIcon,
  SearchIcon,
  ReceiptIcon,
  TableIcon,
  UserIcon,
} from "@/components/ui";

/** Icon of each nav entry key (`lib/domain/manage-nav.ts`). */
export const MANAGE_NAV_ICONS: Record<ManageNavEntry["key"], ReactNode> = {
  dashboard: <GridIcon size={20} />,
  menu: <ListIcon size={20} />,
  tables: <TableIcon size={20} />,
  settings: <ClockIcon size={20} />,
  staff: <UserIcon size={20} />,
  activity: <SearchIcon size={20} />,
  qr: <ReceiptIcon size={20} />,
  reservations: <CalendarIcon size={20} />,
  queue: <QueueIcon size={20} />,
};
