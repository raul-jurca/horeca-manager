import type { AdminAuditRow } from "@repo/shared";
import { auditActorLabel } from "@/lib/admin/audit-actor";
import { formatAdminDateTime } from "@/lib/admin/format-date";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { EmptyState } from "@/components/ui";

/** A readable line for the details of an audit row: only the fields that matter, never raw JSON. */
function detailLine(row: AdminAuditRow): string | null {
  const d = row.details;
  const str = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : null);
  switch (row.action) {
    case "set_tenant_plan":
    case "set_tenant_currency":
      return str("from") && str("to") ? `${str("from")} to ${str("to")}` : null;
    case "update_tenant":
      return str("name_from") && str("name_to") && str("name_from") !== str("name_to")
        ? `${str("name_from")} to ${str("name_to")}`
        : null;
    case "promote_to_owner":
      return str("role_from") ? `${str("role_from")} to owner` : null;
    case "invite_owner":
    case "send_invite":
    case "revoke_invite":
    case "reissue_invite":
      return str("email");
    case "create_tenant":
      return str("plan_code") ? `Plan: ${str("plan_code")}` : null;
    default:
      return null;
  }
}

/** The last 20 admin actions on a restaurant, newest first. */
export function AuditList({ rows }: { rows: AdminAuditRow[] }) {
  const c = ADMIN_COPY.audit;
  return (
    <section aria-labelledby="audit-heading" className="space-y-3">
      <h2 id="audit-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <p className="text-body-sm text-ink-muted">{c.intro}</p>
      {rows.length === 0 ? (
        <EmptyState compact as="p" title={c.empty} />
      ) : (
        <ol className="divide-y divide-line rounded-field border border-line">
          {rows.map((r) => {
            const detail = detailLine(r);
            return (
              <li
                key={r.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
              >
                <p className="text-body text-ink">
                  <span className="font-medium">
                    {c.actions[r.action] ?? c.unknownAction(r.action)}
                  </span>
                  {detail ? <span className="text-ink-muted">: {detail}</span> : null}
                  <span className="text-body-sm text-ink-muted"> (by {auditActorLabel(r)})</span>
                </p>
                <time dateTime={r.at} className="text-body-sm whitespace-nowrap text-ink-muted">
                  {formatAdminDateTime(r.at)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
