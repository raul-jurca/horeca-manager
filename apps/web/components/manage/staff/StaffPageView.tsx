"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { TENANT_ROLES, type StaffInviteRole } from "@repo/shared";
import {
  inviteStaffAction,
  removeMemberAction,
  resendStaffInviteAction,
  revokeStaffInviteAction,
  setMemberActiveAction,
  setMemberNameAction,
  setMemberRoleAction,
} from "@/app/r/[tenant]/manage/staff/actions";
import { STAFF_COPY, staffErrorText } from "@/lib/copy/manage-staff";
import {
  accountsLine,
  filterByRole,
  roleCounts,
  rolesViewerMayGive,
  seatsFull,
  seatsLine,
  seatsOver,
  shortDate,
} from "@/lib/domain/staff-rules";
import type { StaffPageData } from "@/lib/manage/staff";
import type { StaffActionError } from "@/lib/manage/staff-errors";
import { Badge, Button, Card, ClockIcon, Input, Label, Modal } from "@/components/ui";
import { selectClass } from "./select-class";
import { StaffMemberItem, type MemberAction } from "./StaffMemberItem";

type Notice = { tone: "ok" | "error"; text: string } | null;
type Result = { ok: true } | { ok: false; error: StaffActionError };
type Confirm = {
  title: string;
  body: string;
  action: string;
  run: () => Promise<Result>;
  done: string;
};

/** Errors after which the page must reload (the token ended, or the list was stale). */
const REFRESH_ON: readonly StaffActionError[] = [
  "reauth_required",
  "signed_out",
  "not_found",
  "invite_not_open",
  "email_failed",
  "invite_exists",
];

/**
 * The staff page (spec 006 AC 19-27, 32). Client for the forms and confirmations only; the data comes from the
 * server (`loadStaffPage`) and is reloaded with `router.refresh()` after every change. The database enforces each
 * rule, so every action's error is shown as words (`STAFF_COPY.errors`). On the demo tenant everything is read-only.
 */
export function StaffPageView({ data, nowIso }: { data: StaffPageData; nowIso: string }) {
  const router = useRouter();
  const { tenant, viewerRole, summary, members, invites } = data;
  const readOnly = summary.is_demo;
  const [notice, setNotice] = useState<Notice>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const giveRoles = rolesViewerMayGive(viewerRole, summary.invitable_roles);
  const [role, setRole] = useState<StaffInviteRole | "">(giveRoles[0] ?? "");
  const full = seatsFull(summary);
  const [filter, setFilter] = useState<string | null>(null);
  const counts = roleCounts(members, TENANT_ROLES);
  const shown = filterByRole(members, filter);

  /** Run an action, show its result, reload the list. */
  function run(
    fn: () => Promise<Result>,
    done: string,
    after?: (res: Result) => void,
  ): Promise<boolean> {
    setNotice(null);
    return new Promise((resolve) => {
      startTransition(async () => {
        const res = await fn();
        if (res.ok) setNotice({ tone: "ok", text: done });
        else setNotice({ tone: "error", text: staffErrorText(res.error, summary.max_staff) });
        after?.(res);
        if (res.ok || REFRESH_ON.includes(res.error)) router.refresh();
        resolve(res.ok);
      });
    });
  }

  function memberAction(id: string, name: string, a: MemberAction): Promise<boolean> | void {
    const slug = tenant.slug;
    if (a.kind === "role") {
      return run(
        () => setMemberRoleAction(slug, { member_id: id, role: a.role }),
        STAFF_COPY.members.changed(name, STAFF_COPY.roles[a.role]),
      );
    } else if (a.kind === "rename") {
      return run(
        () => setMemberNameAction(slug, { member_id: id, name: a.name }),
        STAFF_COPY.members.renamed(a.name.trim()),
      );
    } else if (a.kind === "off" || a.kind === "on") {
      const on = a.kind === "on";
      setConfirm({
        ...(on ? STAFF_COPY.confirm.on(name) : STAFF_COPY.confirm.off(name)),
        run: () => setMemberActiveAction(slug, { member_id: id, active: on }),
        done: on ? STAFF_COPY.members.turnedOn(name) : STAFF_COPY.members.turnedOff(name),
      });
    } else {
      setConfirm({
        ...STAFF_COPY.confirm.remove(name),
        run: () => removeMemberAction(slug, { member_id: id }),
        done: STAFF_COPY.members.removed(name),
      });
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-title font-semibold text-ink">{STAFF_COPY.title}</h1>
        <p className="text-body text-ink-muted">{STAFF_COPY.intro}</p>
      </header>

      <div role="status" aria-live="polite">
        {notice?.tone === "ok" ? (
          <p className="rounded-lg bg-success-soft px-4 py-3 text-body font-medium text-success-ink">
            <span aria-hidden="true">✓ </span>
            {STAFF_COPY.doneNote} {notice.text}
          </p>
        ) : null}
      </div>
      {notice?.tone === "error" ? (
        <p
          role="alert"
          className="rounded-lg bg-danger-soft px-4 py-3 text-body font-medium text-danger-ink"
        >
          <span aria-hidden="true">! </span>
          {STAFF_COPY.errorPrefix} {notice.text}
        </p>
      ) : null}

      {readOnly ? (
        <p className="rounded-lg bg-info-soft px-4 py-3 text-body text-info-ink">
          {STAFF_COPY.demoNote}
        </p>
      ) : null}

      <Card as="section" aria-labelledby="seats-title" className="space-y-1">
        <h2 id="seats-title" className="text-heading font-semibold text-ink">
          {seatsLine(summary)}
        </h2>
        <p className="text-body-sm text-ink-muted">{STAFF_COPY.seats.hint}</p>
        {seatsOver(summary) ? (
          <p className="text-body-sm font-medium text-warning-ink">
            <span aria-hidden="true">! </span>
            {STAFF_COPY.seats.over}
          </p>
        ) : null}
      </Card>

      {readOnly ? null : (
        <Card as="section" aria-labelledby="invite-title" className="space-y-4">
          <h2 id="invite-title" className="text-heading font-semibold text-ink">
            {STAFF_COPY.invite.title}
          </h2>
          {giveRoles.length === 0 ? (
            <p className="text-body text-ink-muted">{STAFF_COPY.invite.noRoles}</p>
          ) : (
            <form
              className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                if (!role) return;
                const sentTo = email.trim().toLowerCase();
                run(
                  () => inviteStaffAction(tenant.slug, { email, role }),
                  STAFF_COPY.invite.sent(sentTo),
                  (res) => {
                    if (res.ok || res.error === "email_failed") setEmail("");
                  },
                );
              }}
            >
              <Input
                id="invite-email"
                type="email"
                name="email"
                label={STAFF_COPY.invite.email}
                autoComplete="off"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="invite-role">{STAFF_COPY.invite.role}</Label>
                <select
                  id="invite-role"
                  className={`${selectClass} min-h-[52px]`}
                  value={role}
                  onChange={(e) => setRole(e.target.value as StaffInviteRole)}
                >
                  {giveRoles.map((r) => (
                    <option key={r} value={r}>
                      {STAFF_COPY.roles[r]}
                    </option>
                  ))}
                </select>
              </div>
              <Button type="submit" size="md" loading={busy} disabled={full}>
                {busy ? STAFF_COPY.invite.pending : STAFF_COPY.invite.submit}
              </Button>
              {full ? (
                <p className="text-body-sm text-ink-muted sm:col-span-3">{STAFF_COPY.seats.full}</p>
              ) : null}
            </form>
          )}
        </Card>
      )}

      <section aria-labelledby="team-title" className="space-y-3">
        <h2 id="team-title" className="text-heading font-semibold text-ink">
          {STAFF_COPY.members.title}
        </h2>
        <p className="text-body-sm text-ink-muted">{accountsLine(members)}</p>
        {counts.length > 1 ? (
          <div role="group" aria-label={STAFF_COPY.members.filter} className="flex flex-wrap gap-2">
            {[
              { role: null, label: STAFF_COPY.members.all, count: members.length },
              ...counts.map((c) => ({
                role: c.role as string | null,
                label: STAFF_COPY.roles[c.role],
                count: c.count,
              })),
            ].map((c) => (
              <Button
                key={c.role ?? "all"}
                size="sm"
                variant={filter === c.role ? "dark" : "outline"}
                aria-pressed={filter === c.role}
                onClick={() => setFilter(c.role)}
              >
                {c.label} ({c.count})
              </Button>
            ))}
          </div>
        ) : null}
        {members.length === 0 ? (
          <p className="text-body text-ink-muted">{STAFF_COPY.members.empty}</p>
        ) : (
          <ul className="space-y-3">
            {shown.map((m) => (
              <StaffMemberItem
                key={m.member_id}
                member={m}
                viewer={viewerRole}
                invitable={summary.invitable_roles}
                readOnly={readOnly}
                busy={busy}
                nowIso={nowIso}
                onAction={(a) => memberAction(m.member_id, m.display_name, a)}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="invites-title" className="space-y-3">
        <h2 id="invites-title" className="text-heading font-semibold text-ink">
          {STAFF_COPY.invites.title}
        </h2>
        {invites.length === 0 ? (
          <p className="text-body text-ink-muted">{STAFF_COPY.invites.empty}</p>
        ) : (
          <ul className="space-y-3">
            {invites.map((i) => {
              const platform = i.role === "owner";
              const state =
                i.state === "expired"
                  ? STAFF_COPY.invites.expired
                  : i.state === "open_unsent" || !i.expires_at
                    ? STAFF_COPY.invites.notSent
                    : STAFF_COPY.invites.sentUntil(shortDate(i.expires_at));
              return (
                <li
                  key={i.invite_id}
                  className="space-y-3 rounded-card border border-line bg-surface px-4 py-4 sm:px-5"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className="min-w-0 text-body font-semibold text-ink [overflow-wrap:anywhere]">
                      {i.email}
                    </p>
                    <Badge tone="neutral">{STAFF_COPY.roles[i.role]}</Badge>
                    <Badge
                      tone={i.state === "expired" ? "warning" : "info"}
                      icon={<ClockIcon size={14} />}
                    >
                      {state}
                    </Badge>
                  </div>
                  {platform ? (
                    <p className="text-body-sm text-ink-subtle">
                      {STAFF_COPY.invites.platformOwner}
                    </p>
                  ) : readOnly ? null : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        aria-label={`${STAFF_COPY.invites.resend} ${i.email}`}
                        onClick={() =>
                          void run(
                            () => resendStaffInviteAction(tenant.slug, { invite_id: i.invite_id }),
                            STAFF_COPY.invites.resent(i.email),
                          )
                        }
                      >
                        {STAFF_COPY.invites.resend}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        aria-label={`${STAFF_COPY.invites.revoke} ${i.email}`}
                        onClick={() =>
                          setConfirm({
                            ...STAFF_COPY.confirm.revoke(i.email),
                            run: () =>
                              revokeStaffInviteAction(tenant.slug, { invite_id: i.invite_id }),
                            done: STAFF_COPY.invites.revoked(i.email),
                          })
                        }
                      >
                        {STAFF_COPY.invites.revoke}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Modal open={confirm !== null} onClose={() => setConfirm(null)} title={confirm?.title ?? ""}>
        <p className="text-body text-ink-muted">{confirm?.body}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)}>
            {STAFF_COPY.confirm.cancel}
          </Button>
          <Button
            variant="dark"
            onClick={() => {
              const c = confirm;
              setConfirm(null);
              if (c) void run(c.run, c.done);
            }}
          >
            {confirm?.action}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
