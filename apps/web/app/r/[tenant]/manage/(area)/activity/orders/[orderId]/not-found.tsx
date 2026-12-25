import Link from "next/link";
import { buttonClasses } from "@/components/ui";

export default function OrderTimelineNotFound() {
  return (
    <div className="flex flex-col items-start gap-3 rounded-card border border-line bg-surface p-6">
      <h1 className="text-title font-semibold text-ink">Order not found</h1>
      <p className="text-body text-ink-muted">
        This order does not exist in this restaurant, or it was removed.
      </p>
      {/* A relative link keeps the tenant (path or subdomain form): `..` twice from /activity/orders/<id> */}
      <Link
        href="../../activity"
        prefetch={false}
        className={buttonClasses({ variant: "outline" })}
      >
        Back to activity
      </Link>
    </div>
  );
}
