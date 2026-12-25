import { DISPLAY_NAME_MAX, PASSWORD_MIN_LENGTH, type Theme } from "@repo/shared";
import type { AccountError } from "@/lib/account/types";

/** The one message for a wrong login and a wrong current password (spec 010 AC 3): it never says which part was wrong. */
export const WRONG_CREDENTIALS_MESSAGE = "Incorrect email or password.";

/** English UI strings of "My account", forgot password and the reset page (spec 010). One place. */
export const ACCOUNT_COPY = {
  title: "My account",
  /** Prefix of an error line, so it is not shown by colour alone. */
  errorPrefix: "Error:",
  successPrefix: "Done:",
  profile: {
    title: "Profile",
    emailLabel: "Email",
    emailHint: "Your email is how you sign in. It cannot be changed here.",
    nameLabel: "Display name",
    nameHint: `Shown to your colleagues in this restaurant, 1 to ${DISPLAY_NAME_MAX} characters.`,
    nameLockedNote: "Demo accounts share one profile",
    submit: "Save name",
    pending: "Saving…",
    saved: "Your display name was saved.",
  },
  password: {
    title: "Password",
    currentLabel: "Current password",
    newLabel: "New password",
    newHint: `At least ${PASSWORD_MIN_LENGTH} characters, different from the current one.`,
    confirmLabel: "New password again",
    lockedNote: "Demo accounts share one password",
    submit: "Change password",
    pending: "Changing…",
    saved: "Your password was changed. Other devices were signed out.",
  },
  theme: {
    title: "Theme",
    legend: "Colour theme",
    options: {
      system: { label: "System", hint: "Follow this device" },
      light: { label: "Light", hint: "Always light" },
      dark: { label: "Dark", hint: "Always dark" },
    } satisfies Record<Theme, { label: string; hint: string }>,
    submit: "Save theme",
    pending: "Saving…",
    saved: "Your theme was saved.",
    lockedNote: "Demo accounts don't save settings",
  },
  forgot: {
    title: "Forgot your password?",
    body: "Enter your email and we will send you a link to choose a new one.",
    emailLabel: "Email",
    submit: "Send reset link",
    pending: "Sending…",
    /** The same text whether or not the account exists (spec 010 AC 5). */
    neutral: "If an account exists, we sent a link. Check your inbox; it can take a minute.",
    back: "Back to sign in",
  },
  confirm: {
    title: "Continue to your account",
    body: "Press the button to confirm this link and continue.",
    submit: "Continue",
  },
  reset: {
    title: "Choose a new password",
    body: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
    newLabel: "New password",
    confirmLabel: "New password again",
    submit: "Save password",
    pending: "Saving…",
    expiredTitle: "This link has expired",
    expiredBody: "Reset links work once and expire soon. Ask for a new one.",
    expiredAction: "Ask for a new link",
    chooserTitle: "Password saved",
    chooserBody: "You work at more than one restaurant. Where do you want to go?",
  },
  links: {
    forgotPassword: "Forgot password?",
    account: "My account",
    accountOf: (name: string) => `My account (${name})`,
  },
  load: {
    title: "The account page could not load",
    body: "Check the connection and try again.",
    retry: "Try again",
  },
  /** Error line per code. A wrong current password reads like a wrong login (spec 010 AC 3). */
  errors: {
    invalid_input: "Some of the values are not valid. Check them and try again.",
    wrong_password: WRONG_CREDENTIALS_MESSAGE,
    too_many_attempts: "Too many wrong attempts. Wait 15 minutes and try again.",
    demo_account_locked: "Demo accounts cannot change this.",
    weak_password: `That password is not accepted. Use at least ${PASSWORD_MIN_LENGTH} characters and one you have not used here.`,
    signed_out: "Your session has ended. Sign in again.",
    forbidden: "You do not have access to this.",
    reauth_required: "Confirm your password again to continue.",
    link_expired: "This link has expired. Ask for a new one.",
    unavailable: "This is temporarily unavailable. Please try again.",
  } satisfies Record<AccountError, string>,
} as const;

export function accountErrorMessage(error: AccountError): string {
  return ACCOUNT_COPY.errors[error];
}
