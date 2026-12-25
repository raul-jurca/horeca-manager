"use client";

import Link, { useLinkStatus } from "next/link";
import { useEffect, useState } from "react";
import { DataTableSkeleton, LoadingRegion, buttonClasses } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";
import { ACTIVITY_COLUMNS } from "./columns";

const C = ACTIVITY_COPY.more;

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
