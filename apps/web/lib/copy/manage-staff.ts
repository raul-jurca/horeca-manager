import type { TenantRole } from "@repo/shared";
import type { StaffActionError } from "@/lib/manage/staff-errors";

/** English UI strings of `/manage/staff` (spec 006 AC 19-27). `{max}` is the plan's `max_staff`. */
export const STAFF_COPY = {
  title: "Staff",
  loading: "Loading the team…",
  loadError: {
    title: "We could not load the team",
    body: "Nothing was changed. Try again in a moment.",
    retry: "Try again",
  },
  intro: "The people who can sign in to this restaurant, and who is invited.",
  demoNote: "This is the demo restaurant: the team is read-only here.",
  selfNote: "Change your own name in My account.",
  ownerNote: "Owner accounts are managed by the platform.",
  errorPrefix: "Error:",
  doneNote: "Done:",
  seats: {
    hint: "Open invitations count as seats.",
    full: "All staff accounts are in use. Remove an invitation or a person to invite someone else.",
    over: "Your plan allows fewer staff accounts than are in use. Turn someone off or revoke an invitation.",
  },
  invite: {
    title: "Invite someone",
    email: "Email",
    role: "Role",
    submit: "Send invitation",
    pending: "Sending…",
    noRoles: "Your role and plan do not allow inviting anyone.",
    sent: (email: string) => `Invitation sent to ${email}.`,
  },
  members: {
    title: "Team",
    filter: "Filter by role",
    all: "All",
    empty: "No one on the team yet.",
    you: "You",
    active: "Active",
    off: "Off",
    lastActive: "Last active",
    role: (name: string) => `Role of ${name}`,
    changed: (name: string, role: string) => `${name} is now ${role}.`,
    rename: "Rename",
    nameLabel: (name: string) => `Name of ${name}`,
    save: "Save",
    cancel: "Cancel",
    renamed: (name: string) => `Saved: ${name}.`,
    turnOff: "Turn off",
    turnOn: "Turn on",
    remove: "Remove",
    turnedOff: (name: string) => `${name} is turned off.`,
    turnedOn: (name: string) => `${name} is turned on.`,
    removed: (name: string) => `${name} was removed.`,
  },
  confirm: {
    off: (name: string) => ({
      title: `Turn off ${name}?`,
      body: "They are signed out of this restaurant and cannot sign in until you turn them on again.",
      action: "Turn off",
    }),
    on: (name: string) => ({
      title: `Turn on ${name}?`,
      body: "They can sign in to this restaurant again.",
      action: "Turn on",
    }),
    remove: (name: string) => ({
      title: `Remove ${name}?`,
      body: "They lose access to this restaurant. Their account stays, and you can invite them again.",
      action: "Remove",
    }),
    revoke: (email: string) => ({
      title: `Revoke the invitation for ${email}?`,
      body: "The link stops working.",
      action: "Revoke",
    }),
    cancel: "Cancel",
  },
  invites: {
    title: "Open invitations",
    empty: "No open invitations.",
    notSent: "Not sent",
    sentUntil: (date: string) => `Sent, valid until ${date}`,
    expired: "Expired",
    platformOwner: "Owner invitation, managed by the platform",
    resend: "Resend",
    revoke: "Revoke",
    resent: (email: string) => `Invitation sent again to ${email}.`,
    revoked: (email: string) => `Invitation for ${email} revoked.`,
  },
  roles: { owner: "Owner", manager: "Manager", host: "Host", waiter: "Waiter" } satisfies Record<
    TenantRole,
    string
  >,
  errors: {
    invalid_input: "Check the details and try again.",
    signed_out: "Your session ended. Sign in again.",
    forbidden: "Only owners and managers can do this.",
    access_off: "Your access to this restaurant is turned off.",
    not_in_plan: "Admin is not part of this restaurant's plan.",
    reauth_required: "Admin locked again. Type your password to continue.",
    role_rule: "You cannot do that to a person with this role.",
    self: "You cannot change your own account here.",
    owner_invite: "Owner invitations are managed by the platform.",
    owner_role: "Nobody is made an owner here. Owners are managed by the platform.",
    already_member:
      "That person is already on your team. If they are turned off, turn them on instead.",
    role_not_in_plan: "Your plan does not offer this role.",
    max_staff: "Your plan allows {max} staff accounts.",
    last_owner: "The last owner cannot be changed, turned off or removed.",
    not_found: "That person or invitation no longer exists. The list was refreshed.",
    invite_exists: "There is already an open invitation for that email.",
    invite_not_open: "That invitation is no longer open. The list was refreshed.",
    invite_rate_limited: "This invitation was sent 5 times in the last hour. Try again later.",
    invite_rate_limited_tenant:
      "Your restaurant sent 20 invitation emails in the last hour. Try again later.",
    demo_locked_members: "The demo team cannot be changed.",
    demo_locked_invites: "Invitations are turned off on the demo restaurant.",
    demo_locked_account: "Demo accounts cannot be changed.",
    email_failed:
      "The invitation was saved, but the email could not be sent. Use Resend to try again.",
    unavailable: "Something went wrong. Try again in a moment.",
  } satisfies Record<StaffActionError, string>,
} as const;

export function staffErrorText(error: StaffActionError, maxStaff: number | null): string {
  return STAFF_COPY.errors[error].replace("{max}", String(maxStaff ?? ""));
}
