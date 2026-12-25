import { DISPLAY_NAME_MAX, PASSWORD_MIN_LENGTH } from "@repo/shared";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import type { InviteError } from "@/lib/invite/errors";

/** The prefilled display name of a new owner (spec 010 AC 10). */
export const DEFAULT_OWNER_NAME = "Owner";

/** English UI strings of `/invite/<id>` and of the open invites on the account page (spec 010 AC 9, 10). */
export const INVITE_COPY = {
  errorPrefix: "Error:",
  accept: {
    eyebrow: "Invitation",
    title: (restaurant: string) => `Join ${restaurant}`,
    body: (restaurant: string) =>
      `You have been invited to be an owner of ${restaurant}. Accepting gives you access to its management area.`,
    signedInAs: (email: string) => `Signed in as ${email}`,
    newPasswordIntro: `First choose a password for your account (at least ${PASSWORD_MIN_LENGTH} characters).`,
    newPasswordLabel: "Password",
    confirmPasswordLabel: "Password again",
    nameLabel: "Display name",
    nameHint: `Shown to your colleagues, 1 to ${DISPLAY_NAME_MAX} characters.`,
    submit: "Accept invitation",
    pending: "Accepting…",
  },
  signedOut: {
    title: "Sign in to accept this invitation",
    body: "Open the link in your invitation email again: it signs you in. If you already have a password, sign in at your restaurant's login page: your invitations are listed under My account.",
    action: "Go to the start page",
  },
  refused: {
    title: "This invite can't be used",
    body: "It may be meant for another email address, or it expired, was withdrawn or was already accepted. Ask whoever invited you to send it again: the restaurant's owner or manager, or the platform administrator for an owner invitation.",
    signedInAs: (email: string) => `You are signed in as ${email}.`,
    signOut: "Sign out and try another account",
    home: "Go to the start page",
  },
  list: {
    title: "Invitations",
    intro: "You were invited to be an owner of these restaurants.",
    expires: (date: string) => `Expires ${date}`,
    review: "Review and accept",
    reviewFor: (name: string) => `Review and accept the invitation to ${name}`,
  },
  errors: {
    ...ACCOUNT_COPY.errors,
    email_mismatch:
      "You are signed in with a different email than the one invited. Sign out and use the invited address.",
    password_required: "Set a password first, then accept the invitation.",
    invite_unusable:
      "This invite can't be used. Ask whoever invited you to send it again: the restaurant's owner or manager, or the platform administrator for an owner invitation.",
  } satisfies Record<InviteError, string>,
} as const;

export function inviteErrorMessage(error: InviteError): string {
  return INVITE_COPY.errors[error];
}
