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
  loadError: {
    title: "Something went wrong",
    body: "The platform admin area could not load. Check the connection and try again.",
    retry: "Try again",
  },
  notFound: { title: "Restaurant not found", back: "Back to restaurants" },
  forbidden: { title: "No access", body: "This account is not a platform admin." },
  actions: {
    signInAgain: "Sign in again",
    confirmPassword: "Confirm your password",
  },
  tenants: {
    title: "Restaurants",
    count: (n: number) => (n === 1 ? "1 restaurant" : `${n} restaurants`),
    empty: "No restaurants yet.",
    details: "Details",
    open: (name: string) => `Details, ${name}`,
    columns: {
      name: "Restaurant",
      slug: "Slug",
      timezone: "Timezone",
      plan: "Plan",
      format: "Money format",
    },
    demo: "Demo",
    back: "All restaurants",
  },
  details: {
    heading: "Details",
    name: "Name",
    slug: "Slug",
    timezone: "Timezone",
    plan: "Plan",
    kind: "Kind",
    demo: "Demo restaurant",
    live: "Live restaurant",
  },
  format: {
    heading: "Money format",
    readOnlyNote:
      "Read only. Only the currency can be changed here; the symbol and separators stay as they are.",
    example: "Example",
    currency: "Currency",
    symbol: "Symbol",
    position: "Symbol position",
    space: "Space after symbol",
    decimal: "Decimal separator",
    thousands: "Thousands separator",
    prefix: "Before the number",
    suffix: "After the number",
    yes: "Yes",
    no: "No",
    separatorNames: {
      ",": "comma (,)",
      ".": "dot (.)",
      "\u00a0": "non-breaking space",
      "": "none",
    } as Record<string, string>,
  },
  currency: {
    heading: "Change currency",
    label: "Currency code",
    hint: "Three-letter ISO 4217 code, for example EUR. Pick one from the list.",
    invalid: "Choose a code from the list.",
    unchanged: "This is already the current currency.",
    submit: "Save currency",
    pending: "Saving…",
    saved: (code: string) => `Currency changed to ${code}.`,
    warningLabel: "Warning:",
    warning:
      "Changing the currency relabels the menu without converting prices. It is refused while an order is open.",
    previewEmpty: "Enter a currency code to see a preview.",
    previewHeading: "Preview",
    previewNote:
      "With the restaurant's current separators and position, and the ISO code as the symbol.",
  },
} as const;

/** Text for an action error code (never a raw database message). */
export function adminErrorMessage(error: AdminActionError): string {
  return ADMIN_COPY.errors[error];
}
