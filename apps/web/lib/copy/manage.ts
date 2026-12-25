import type { ManageAccessError } from "@repo/shared";

/** English UI strings of the `/manage` re-auth form and shell (spec 006 AC 2, 3, 5). One place. */
export const MANAGE_COPY = {
  unlock: {
    pageTitle: "Enter Admin",
    title: "To enter Admin, type your password",
    intro:
      "Enter your account's password. A tablet PIN is not enough here, because the tablet is shared by all staff.",
    passwordLabel: (email: string) => (email ? `Password for ${email}` : "Password"),
    submit: "Unlock",
    pending: "Unlocking…",
    demoNote: "Demo: the password is",
    sessionNote: "Access closes when you leave Admin or after 10 minutes without activity.",
    back: "Back to POS",
    signIn: "Sign in again",
    errorPrefix: "Error:",
  },
  /** One message per action error key. `too_many_attempts` is the spec's wording (AC 2). */
  errors: {
    invalid_input: "Type your password.",
    signed_out: "Your session ended. Sign in again.",
    forbidden: "Only owners and managers can open Admin.",
    access_off: "Your access to this restaurant is turned off.",
    not_in_plan: "Admin is not part of this restaurant's plan.",
    reauth_required: "Type your password to continue.",
    wrong_password: "Incorrect password. Try again.",
    too_many_attempts: "Too many attempts, try again in 15 minutes.",
    unavailable: "We could not check your password. Try again in a moment.",
  } satisfies Record<ManageAccessError, string>,
  shell: {
    navLabel: "Admin",
    checking: "Checking that Admin is still unlocked…",
    nav: {
      dashboard: "Dashboard",
      menu: "Menu",
      tables: "Tables",
      settings: "Settings",
      staff: "Staff",
      activity: "Activity",
      qr: "QR code",
      reservations: "Reservation settings",
      queue: "Queue settings",
    },
    leavesAdminNote: "Leaves Admin and locks it",
    sessionTitle: "Admin access is on",
    sessionNote: "Locked again after 10 minutes without activity, or when you leave Admin.",
    closeNow: "Close now",
  },
} as const;
