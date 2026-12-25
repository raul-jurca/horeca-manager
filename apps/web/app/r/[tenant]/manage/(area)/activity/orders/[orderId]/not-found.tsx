import Link from "next/link";
import { buttonClasses } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";

export default function OrderTimelineNotFound() {
  return (
    <div className="flex flex-col items-start gap-3 rounded-card border border-line bg-surface p-6">
      <h1 className="text-title font-semibold text-ink">{ACTIVITY_COPY.timeline.notFoundTitle}</h1>
      <p className="text-body text-ink-muted">{ACTIVITY_COPY.timeline.notFoundBody}</p>
      {/* A relative link keeps the tenant (path or subdomain form): `..` twice from /activity/orders/<id> */}
      <Link
        href="../../activity"
        prefetch={false}
        className={buttonClasses({ variant: "outline" })}
      >
        {ACTIVITY_COPY.timeline.back}
      </Link>
    </div>
  );
}
