import Link from "next/link";
import type { MyOpenInvite } from "@repo/shared";
import { buttonClasses } from "@/components/ui";
import { formatAdminDate } from "@/lib/admin/format-date";
import { INVITE_COPY } from "@/lib/copy/invite";

/**
 * The signed-in user's open owner invites (spec 010 AC 10, "From the account page"): an existing user can
 * accept from here. Each links to `/invite/<id>`, where the accept form and every check live. Renders nothing
 * when there are none.
 */
export function OpenInvites({ invites }: { invites: readonly MyOpenInvite[] }) {
  if (invites.length === 0) return null;
  const c = INVITE_COPY.list;
  return (
    <section aria-labelledby="invites-heading" className="space-y-4">
      <h2 id="invites-heading" className="text-heading font-semibold text-ink">
        {c.title}
      </h2>
      <p className="text-body text-ink-muted">{c.intro}</p>
      <ul aria-label={c.title} className="divide-y divide-line rounded-field border border-line">
        {invites.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="break-words text-body font-medium text-ink">{i.tenant_name}</p>
              <p className="text-body-sm text-ink-muted">
                {c.expires(formatAdminDate(i.expires_at))}
              </p>
            </div>
            <Link
              href={`/invite/${i.id}`}
              aria-label={c.reviewFor(i.tenant_name)}
              className={buttonClasses({ variant: "outline", size: "md" })}
            >
              {c.review}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
