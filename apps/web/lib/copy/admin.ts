import type { AdminActionError } from "@/lib/auth/admin-types";

/** "limit 2". An unlimited plan is never over a limit, so there is no "no limit" text. */
function planLimit(max: number): string {
  return `limit ${max}`;
}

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
  /** Tone word of a success line, the counterpart of `errorPrefix`. */
  successPrefix: "Done:",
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
    slug_reserved: "That slug is reserved. Choose another one.",
    slug_taken: "A restaurant with that slug already exists. Choose another one.",
    tenant_not_empty:
      "This restaurant is not empty, so it cannot be deleted. It has staff, an accepted invite, or data such as areas, tables, hours or a menu.",
    invite_exists: "There is already an open invite for this email.",
    invite_not_open: "That invite is no longer open. Reload the page to see its state.",
    invite_rate_limited:
      "This invite was already sent 5 times in the last hour. Try again in a while.",
    invite_demo_account:
      "That email belongs to a demo account, which cannot become an owner. Use another email.",
    tenant_deactivated: "This restaurant is deactivated. Reactivate it to send invites.",
    tenant_is_demo: "The demo restaurant cannot be deactivated.",
    stale_billing: "The billing date changed. Reload the page to see the current date.",
    email_failed:
      "The invite was recorded but the email could not be sent. Use Resend to try again.",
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
    newRestaurant: "New restaurant",
    search: {
      label: "Search by name or slug",
      submit: "Search",
      clear: "Clear search",
    },
    columns2: { created: "Created", owner: "Owner" },
    ownerState: {
      has_owner: "Has owner",
      invite_open: "Invite open",
      no_owner: "No owner",
    },
    noResults: (q: string) => `No restaurants match "${q}".`,
    paging: {
      label: "Pages",
      previous: "Previous page",
      next: "Next page",
      status: (page: number, pages: number, total: number) =>
        `Page ${page} of ${pages} (${total} restaurants)`,
    },
  },
  create: {
    title: "New restaurant",
    intro:
      "Creates an empty restaurant. Invite its owner afterwards from the restaurant's page. The slug cannot be changed later.",
    name: "Name",
    nameHint: "1 to 80 characters.",
    slug: "Slug",
    slugHint:
      "Lowercase letters, digits and single hyphens, 3 to 40 characters. Used in the address.",
    slugProblems: {
      empty: "Enter a slug.",
      too_short: "Too short: use at least 3 characters.",
      too_long: "Too long: use at most 40 characters.",
      format: "Use lowercase letters, digits and single hyphens. No hyphen at the start or end.",
      reserved: "That slug is reserved. Choose another one.",
    },
    slugOk: (slug: string) => `Valid. The page will be at /r/${slug}.`,
    timezone: "Timezone",
    currency: "Currency code",
    currencyHint: "Three-letter ISO 4217 code, for example RON or EUR. Pick one from the list.",
    currencyInvalid: "Choose a code from the list.",
    plan: "Plan",
    planPlaceholder: "Choose a plan",
    planHint: "There is no default. You can change the plan later.",
    planRequired: "Choose a plan.",
    submit: "Create restaurant",
    pending: "Creating…",
    cancel: "Cancel",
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
  edit: {
    heading: "Name and timezone",
    name: "Name",
    timezone: "Timezone",
    submit: "Save changes",
    pending: "Saving…",
    saved: "Saved.",
    unchanged: "No changes to save.",
    slugNote: "The slug cannot be changed.",
  },
  plan: {
    heading: "Plan",
    current: (name: string) => `Current plan: ${name}`,
    label: "Change plan",
    submit: "Save plan",
    pending: "Saving…",
    saved: (name: string) => `Plan changed to ${name}.`,
    same: "This is already the current plan.",
    warningLabel: "Warning:",
    warningIntro: (plan: string) =>
      `${plan} allows fewer than this restaurant has now. Existing staff and areas are kept; only new ones are refused. Over the limit:`,
    staff: (count: number, max: number) => `Staff: ${count} now, ${planLimit(max)}`,
    areas: (count: number, max: number) => `Areas: ${count} now, ${planLimit(max)}`,
    usage: "Current use",
    usageLine: (staff: number, areas: number) => `${staff} staff, ${areas} areas`,
    demoNote:
      "This is the demo restaurant. Its visitors can switch its plan again, and this change shows up for them at once.",
  },
  invites: {
    heading: "Owner invites",
    intro:
      "Send an invite to email the owner a link. It is valid for 7 days, and the owner accepts it after signing in with that email. An invite never gives access by itself. A restaurant can have more than one owner.",
    email: "Owner email",
    emailInvalid: "Enter a valid email address.",
    submit: "Invite owner",
    pending: "Inviting…",
    invited: (email: string) => `Invite stored for ${email}.`,
    empty: "No invites yet.",
    state: {
      open_unsent: "Open, not sent yet",
      open_sent: (date: string) => `Open, expires ${date}`,
      accepted: "Accepted",
      expired: "Expired",
      revoked: "Revoked",
    },
    created: (date: string) => `Created ${date}`,
    send: "Send",
    resend: "Resend",
    sendFor: (email: string) => `Send invite to ${email}`,
    resendFor: (email: string) => `Resend invite to ${email}`,
    sent: (email: string, date: string) => `Invite sent to ${email}. It is valid until ${date}.`,
    sentDate: (date: string) => `Sent ${date}`,
    revoke: "Revoke",
    reissue: "Re-issue",
    revokeFor: (email: string) => `Revoke invite for ${email}`,
    reissueFor: (email: string) => `Re-issue invite for ${email}`,
    revoked: (email: string) => `Invite for ${email} revoked.`,
    reissued: (email: string) => `Invite for ${email} re-issued.`,
    list: "Invites",
  },
  audit: {
    heading: "Activity",
    intro:
      "The last 20 changes to this restaurant: by platform admins, and invitees accepting an invite.",
    empty: "No activity yet.",
    actions: {
      create_tenant: "Restaurant created",
      update_tenant: "Name or timezone changed",
      set_tenant_currency: "Currency changed",
      set_tenant_plan: "Plan changed",
      invite_owner: "Owner invited",
      revoke_invite: "Invite revoked",
      reissue_invite: "Invite re-issued",
      send_invite: "Invite sent",
      accept_invite: "Invite accepted",
      promote_to_owner: "Member promoted to owner",
    } as Record<string, string>,
    /** Who did it. Accepting and promotion are done by the invitee, not by a platform admin. */
    actorAdmin: "Platform admin",
    actorInvitee: (who: string) => `Invitee ${who}`,
    actorInviteeUnknown: "Invitee",
    unknownAction: (action: string) => `Change: ${action}`,
  },
  remove: {
    heading: "Delete restaurant",
    hint: "Only an empty restaurant can be deleted: no staff, no accepted invite, and no areas, tables, hours or menu. Use it to undo a restaurant created by mistake. The slug becomes free again.",
    demo: "The demo restaurant cannot be deleted.",
    start: "Delete restaurant",
    confirmTitle: (name: string) => `Delete ${name}?`,
    confirmBody: "This cannot be undone. Open invites are deleted with it.",
    confirm: "Yes, delete it",
    cancel: "Keep it",
    pending: "Deleting…",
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
