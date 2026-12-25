"use client";

import Link, { useLinkStatus } from "next/link";
import { useEffect, useState } from "react";
import {
  DataTableSkeleton,
  LoadingRegion,
  buttonClasses,
  type DataTableColumnLayout,
} from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";

const C = ACTIVITY_COPY.more;

/**
 * The columns of an activity entry (time, person, action, table and order), as the layout the "Load 50 more"
 * placeholder uses: `DataTableSkeleton` draws these as rows, three of them, below the list. On a phone the entry
 * stacks, so only the time and the action stay as columns there.
 */
const ACTIVITY_COLUMNS: readonly DataTableColumnLayout[] = [
  { key: "time", header: ACTIVITY_COPY.list.time, width: "5rem" },
  { key: "who", header: "", hideBelow: "md", width: "12rem" },
  { key: "what", header: "" },
  { key: "where", header: "", hideBelow: "md", align: "end" },
];

/** Rendered inside the `Link`: `useLinkStatus` only works in a descendant of one. It reports the pending state up. */
function PendingReporter({ onChange }: { onChange: (pending: boolean) => void }) {
  const { pending } = useLinkStatus();
  useEffect(() => {
    onChange(pending);
    return () => onChange(false);
  }, [pending, onChange]);
  return null;
}

/**
 * "Load 50 more" (spec 014 AC 8). The next page is a link (the URL is the state), and while it loads the entries
 * already on screen stay and three placeholder rows (`DataTableSkeleton`, no header) appear below them, inside a
 * `LoadingRegion`. `prefetch={false}` keeps the pending state, which `useLinkStatus` skips for a prefetched route.
 */
export function ActivityLoadMore({ href }: { href: string }) {
  const [pending, setPending] = useState(false);
  return (
    <>
      {pending ? (
        <LoadingRegion what={C.loadingMore}>
          <DataTableSkeleton columns={ACTIVITY_COLUMNS} rows={3} showHeader={false} />
        </LoadingRegion>
      ) : null}
      <nav aria-label={C.olderHint} className="flex justify-center">
        <Link
          href={href}
          prefetch={false}
          rel="next"
          className={buttonClasses({ variant: "outline", size: "lg" })}
        >
          {C.older}
          <PendingReporter onChange={setPending} />
        </Link>
      </nav>
    </>
  );
}
