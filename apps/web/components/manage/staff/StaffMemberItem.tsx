"use client";

import { useState } from "react";
import type { StaffInviteRole, StaffMemberRow, TenantRole } from "@repo/shared";
import { STAFF_COPY } from "@/lib/copy/manage-staff";
import {
  lastActiveText,
  rolesViewerMayGive,
  viewerMayManageMember,
} from "@/lib/domain/staff-rules";
import { selectClass } from "./select-class";
import { Badge, Button, CheckIcon, CloseIcon, Input, Label, UserIcon } from "@/components/ui";

export type MemberAction =
  | { kind: "role"; role: StaffInviteRole }
  | { kind: "rename"; name: string }
  | { kind: "off" }
  | { kind: "on" }
  | { kind: "remove" };

/**
 * One person of the team: name, role and status as words, "Last active", and (when the viewer may) the controls.
 * Turning off, on and removing ask for confirmation in the parent (`onAction` for those only opens it).
 */
export function StaffMemberItem({
  member,
  viewer,
  invitable,
  readOnly,
  busy,
  nowIso,
  onAction,
}: {
  member: StaffMemberRow;
  viewer: TenantRole;
  invitable: readonly StaffInviteRole[];
  readOnly: boolean;
  busy: boolean;
  nowIso: string;
  /** Resolves true when the change went through (a rename form stays open on a refusal). */
  onAction: (a: MemberAction) => Promise<boolean> | void;
}) {
  const copy = STAFF_COPY.members;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(member.display_name);
  const may = !readOnly && viewerMayManageMember(viewer, member);
  const options = rolesViewerMayGive(viewer, invitable);
  const roleLabel = STAFF_COPY.roles[member.role];
  // The current role stays in the list even when the plan or the viewer would not offer it.
  const current = (options as readonly string[]).includes(member.role) ? [] : [member.role];

  return (
    <li className="space-y-3 rounded-card border border-line bg-surface px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 text-heading font-semibold text-ink [overflow-wrap:anywhere]">
          {member.display_name}
        </p>
        {member.is_self ? (
          <Badge tone="brand" icon={<UserIcon size={14} />}>
            {copy.you}
          </Badge>
        ) : null}
        <Badge tone="neutral">{roleLabel}</Badge>
        {member.active ? (
          <Badge tone="success" icon={<CheckIcon size={14} />}>
            {copy.active}
          </Badge>
        ) : (
          <Badge tone="warning" icon={<CloseIcon size={14} />}>
            {copy.off}
          </Badge>
        )}
      </div>
      <p className="text-body-sm text-ink-muted [overflow-wrap:anywhere]">{member.email}</p>
      <p className="text-body-sm text-ink-muted">
        {copy.lastActive}: {lastActiveText(member.last_seen_at, nowIso)}
      </p>
      {member.is_self && !readOnly ? (
        <p className="text-body-sm text-ink-subtle">{STAFF_COPY.selfNote}</p>
      ) : null}
      {member.role === "owner" && !member.is_self ? (
        <p className="text-body-sm text-ink-subtle">{STAFF_COPY.ownerNote}</p>
      ) : null}
      {may ? (
        renaming ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await onAction({ kind: "rename", name: name.trim() });
              if (ok !== false) setRenaming(false);
            }}
          >
            <div className="min-w-0 flex-1">
              <Input
                id={`name-${member.member_id}`}
                label={copy.nameLabel(member.display_name)}
                value={name}
                maxLength={60}
                required
                pattern=".*\S.*"
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <Button type="submit" size="sm" disabled={busy}>
              {copy.save}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => {
                setRenaming(false);
                setName(member.display_name);
              }}
            >
              {copy.cancel}
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            {options.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`role-${member.member_id}`}>{copy.role(member.display_name)}</Label>
                <select
                  id={`role-${member.member_id}`}
                  className={selectClass}
                  value={member.role}
                  disabled={busy}
                  onChange={(e) =>
                    onAction({ kind: "role", role: e.target.value as StaffInviteRole })
                  }
                >
                  {[...current, ...options].map((r) => (
                    <option key={r} value={r} disabled={current.includes(r)}>
                      {STAFF_COPY.roles[r as TenantRole]}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={`${copy.rename} ${member.display_name}`}
              onClick={() => setRenaming(true)}
            >
              {copy.rename}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={`${member.active ? copy.turnOff : copy.turnOn} ${member.display_name}`}
              onClick={() => onAction({ kind: member.active ? "off" : "on" })}
            >
              {member.active ? copy.turnOff : copy.turnOn}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={`${copy.remove} ${member.display_name}`}
              onClick={() => onAction({ kind: "remove" })}
            >
              {copy.remove}
            </Button>
          </div>
        )
      ) : null}
    </li>
  );
}
