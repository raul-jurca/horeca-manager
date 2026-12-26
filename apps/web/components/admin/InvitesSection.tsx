"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { adminInviteOwnerInputSchema, type AdminInviteRow, type InviteState } from "@repo/shared";
import { inviteOwner, reissueInvite, revokeInvite, sendInvite } from "@/app/admin/tenants/actions";
import { formatAdminDate } from "@/lib/admin/format-date";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { inviteActions } from "@/lib/domain/admin-onboarding";
import {
  AlertIcon,
  Badge,
  Button,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  EmptyState,
  Input,
  PendingButton,
  type BadgeTone,
} from "@/components/ui";
import type { ReactNode } from "react";
import { FormNotice, notice, type FormNoticeValue } from "@/components/manage/FormNotice";
import { AdminError } from "./AdminError";

const STATE_BADGE: Record<InviteState, { tone: BadgeTone; icon: ReactNode }> = {
  open_unsent: { tone: "info", icon: <ClockIcon size={14} aria-hidden="true" /> },
  open_sent: { tone: "info", icon: <ClockIcon size={14} aria-hidden="true" /> },
  accepted: { tone: "success", icon: <CheckIcon size={14} aria-hidden="true" /> },
  expired: { tone: "warning", icon: <AlertIcon size={14} aria-hidden="true" /> },
  revoked: { tone: "neutral", icon: <CloseIcon size={14} aria-hidden="true" /> },
};

function stateLabel(invite: AdminInviteRow): string {
  const s = ADMIN_COPY.invites.state;
  switch (invite.state) {
    case "open_unsent":
      return s.open_unsent;
    case "open_sent":
      return s.open_sent(invite.expires_at ? formatAdminDate(invite.expires_at) : "");
    default:
      return s[invite.state];
  }
}

/**
 * Owner invites of one restaurant (spec 009 amendment 2, AC 14): the list with each invite's state as
 * text and an icon, the invite form, send / resend (spec 010 AC 9) and revoke / re-issue. Errors, including
 * the hourly send limit and a failed email, show in the alert line under the list.
 */
export function InvitesSection({
  tenantId,
  invites,
}: {
  tenantId: string;
  invites: AdminInviteRow[];
}) {
  const router = useRouter();
  const c = ADMIN_COPY.invites;
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [note, setNote] = useState<FormNoticeValue>(null);
  const [error, setError] = useState<AdminActionError | null>(null);
  const [pending, startTransition] = useTransition();

  const emailOk = adminInviteOwnerInputSchema.safeParse({ tenant_id: tenantId, email }).success;

  function run(
    task: () => Promise<{ ok: true; message: string } | { ok: false; error: AdminActionError }>,
  ) {
    setNote(null);
    setError(null);
    startTransition(async () => {
      const result = await task();
      if (result.ok) {
        setNote(notice("ok", result.message));
        router.refresh();
      } else {
        setError(result.error);
        router.refresh(); // the invite may have changed under us (invite_not_open)
      }
    });
  }

  function invite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitted(true);
    if (!emailOk || pending) return;
    run(async () => {
      const res = await inviteOwner({ tenant_id: tenantId, email });
      if (!res.ok) return res;
      setEmail("");
      setSubmitted(false);
      return { ok: true, message: c.invited(res.data.email) };
    });
  }

  return (
    <section aria-labelledby="invites-heading" className="space-y-4">
      <h2 id="invites-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <p className="text-body-sm text-ink-muted">{c.intro}</p>

      {invites.length === 0 ? (
        <EmptyState compact as="p" title={c.empty} />
      ) : (
        <ul aria-label={c.list} className="divide-y divide-line rounded-field border border-line">
          {invites.map((i) => {
            const actions = inviteActions(i.state);
            const badge = STATE_BADGE[i.state];
            return (
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="break-all text-body font-medium text-ink">{i.email}</p>
                  <p className="flex flex-wrap items-center gap-2 text-body-sm text-ink-muted">
                    <Badge tone={badge.tone} icon={badge.icon}>
                      {stateLabel(i)}
                    </Badge>
                    <span>{c.created(formatAdminDate(i.created_at))}</span>
                    {i.sent_at ? <span>{c.sentDate(formatAdminDate(i.sent_at))}</span> : null}
                  </p>
                </div>
                {actions.send || actions.resend || actions.revoke || actions.reissue ? (
                  <div className="flex flex-wrap gap-2">
                    {actions.send || actions.resend ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={pending}
                        aria-label={actions.send ? c.sendFor(i.email) : c.resendFor(i.email)}
                        onClick={() =>
                          run(async () => {
                            const res = await sendInvite({ invite_id: i.id });
                            return res.ok
                              ? {
                                  ok: true,
                                  message: c.sent(
                                    res.data.email,
                                    formatAdminDate(res.data.expires_at),
                                  ),
                                }
                              : res;
                          })
                        }
                      >
                        {actions.send ? c.send : c.resend}
                      </Button>
                    ) : null}
                    {actions.reissue ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        aria-label={c.reissueFor(i.email)}
                        onClick={() =>
                          run(async () => {
                            const res = await reissueInvite({ invite_id: i.id });
                            return res.ok ? { ok: true, message: c.reissued(i.email) } : res;
                          })
                        }
                      >
                        {c.reissue}
                      </Button>
                    ) : null}
                    {actions.revoke ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        aria-label={c.revokeFor(i.email)}
                        onClick={() =>
                          run(async () => {
                            const res = await revokeInvite({ invite_id: i.id });
                            return res.ok ? { ok: true, message: c.revoked(i.email) } : res;
                          })
                        }
                      >
                        {c.revoke}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={invite} noValidate className="space-y-3">
        <Input
          id="invite-email"
          name="email"
          type="email"
          label={c.email}
          required
          maxLength={320}
          autoComplete="off"
          value={email}
          error={submitted && !emailOk ? c.emailInvalid : undefined}
          onChange={(e) => {
            setEmail(e.target.value);
            setNote(null);
            setError(null);
          }}
        />
        <PendingButton type="submit" pending={pending} pendingLabel={c.pending}>
          {c.submit}
        </PendingButton>
      </form>

      <FormNotice
        value={note}
        okPrefix={ADMIN_COPY.successPrefix}
        errorPrefix={ADMIN_COPY.errorPrefix}
      />
      {error ? <AdminError error={error} next={`/admin/tenants/${tenantId}`} /> : null}
    </section>
  );
}
