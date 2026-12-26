import { CLOSED_ONLINE_COPY } from "@/lib/copy/tenant-closed";
import { Notice } from "@/components/ui";

/**
 * "The restaurant is temporarily closed online. Contact it directly: <phone>." on a guest's private link while the
 * restaurant is deactivated. The phone is a `tel:` link; without one the sentence ends at "directly.".
 */
export function ClosedNotice({ phone, className }: { phone: string | null; className?: string }) {
  const c = CLOSED_ONLINE_COPY;
  return (
    <Notice tone="info" label={c.label} className={className} data-testid="closed-notice">
      {" "}
      {c.before}
      {phone ? (
        <>
          :{" "}
          <a
            href={`tel:${phone.replace(/[^\d+]/g, "")}`}
            className="focus-ring inline-flex min-h-11 items-center font-medium underline underline-offset-4"
          >
            {phone}
          </a>
        </>
      ) : null}
      .
    </Notice>
  );
}
