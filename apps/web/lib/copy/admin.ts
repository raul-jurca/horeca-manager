import type { AdminActionError } from "@/lib/auth/admin-types";

/** English UI strings of the platform admin area (spec 009). One place, so A3 can restyle without hunting. */
export const ADMIN_COPY = {
  areaName: "Platform admin",
  login: {
    title: "Platform admin sign-in",
    emailLabel: "Email",
    passwordLabel: "Password",
    submit: "Sign in",
    pending: "Signing in…",
  },
  reauth: {
    title: "Confirm your password",
    body: "Enter your password again to open the admin area. You stay confirmed for 10 minutes of inactivity.",
    passwordLabel: "Password",
    submit: "Confirm",
    pending: "Checking…",
    signedInAs: (email: string) => `Signed in as ${email}`,
    switchAccount: "Sign out",
  },
  signOut: "Sign out",
  /** Prefix of an error line, so it is not shown by colour alone. */
  errorPrefix: "Error:",
  /** Error line per action error code. `invalid_credentials` is the same for a wrong password and a non-admin. */
  errors: {
    invalid_input: "Some of the values are not valid.",
    invalid_credentials: "Wrong email or password.",
    signed_out: "Your session has ended. Sign in again.",
    forbidden: "You do not have access to the platform admin area.",
    reauth_required: "Confirm your password again to continue.",
    not_found: "That restaurant does not exist.",
    open_orders:
      "This restaurant has open orders. Close or cancel them first, then change the currency.",
    unavailable: "The service is not available right now. Try again in a moment.",
  } satisfies Record<AdminActionError, string>,
  tenants: {
    title: "Restaurants",
    empty: "No restaurants yet.",
  },
  currency: {
    heading: "Currency",
    label: "Currency",
    submit: "Save currency",
    pending: "Saving…",
    saved: (code: string) => `Currency changed to ${code}.`,
    relabelWarning:
      "Changing the currency relabels the menu and the bills. Prices are not converted.",
    openOrdersWarning: "The change is refused while the restaurant has an open order.",
  },
} as const;

/** Text for an action error code (never a raw database message). */
export function adminErrorMessage(error: AdminActionError): string {
  return ADMIN_COPY.errors[error];
}
