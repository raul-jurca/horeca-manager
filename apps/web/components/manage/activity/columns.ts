import type { DataTableColumnLayout } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";

/**
 * The columns of an activity entry (time, person, action, table and order), as the layout the "Load 50 more"
 * placeholder uses: `DataTableSkeleton` draws these as rows, three of them, below the list. On a phone the entry
 * stacks, so only the time and the action stay as columns there.
 */
export const ACTIVITY_COLUMNS: readonly DataTableColumnLayout[] = [
  { key: "time", header: ACTIVITY_COPY.list.time, width: "5rem" },
  { key: "who", header: "", hideBelow: "md", width: "12rem" },
  { key: "what", header: "" },
  { key: "where", header: "", hideBelow: "md", align: "end" },
];
