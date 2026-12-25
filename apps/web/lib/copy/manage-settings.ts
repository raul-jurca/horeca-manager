import type { SettingsActionError, TimezoneBlocker } from "@/lib/manage/settings-errors";

/** English UI strings of `/manage/settings` and `/manage/menu` (spec 006 AC 6-13). One place. */

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const BLOCKERS: Record<TimezoneBlocker, string> = {
  orders: "an order is open",
  reservations: "a reservation is waiting or booked",
  queue: "someone is waiting in the queue",
};

const ERRORS: Record<SettingsActionError, string> = {
  invalid_input: "Check the highlighted fields and try again.",
  signed_out: "Your session ended. Sign in again.",
  forbidden: "Only owners and managers can change this.",
  access_off: "Your access to this restaurant is turned off.",
  not_in_plan: "This is not part of this restaurant's plan.",
  reauth_required: "Admin locked. Reload the page and type your password.",
  owner_only: "Only an owner can change the {field}.",
  hours_overlap: "These opening times overlap on {day}. Change them and save again.",
  timezone_blocked:
    "The timezone cannot change yet: {blockers}. Close open orders, move future bookings and clear the queue first.",
  category_not_empty: "Move or delete its items first.",
  too_many_public_items: "The page shows at most four dishes. Remove one and publish again.",
  not_found: "That item or category no longer exists. The list was reloaded.",
  demo_locked:
    "This is the demo restaurant: its name, description, address and phone cannot change.",
  unavailable: "We could not save. Nothing was changed. Try again in a moment.",
};

/** The sentence for an action failure. `detail` is the field or weekday; `blockers` is for `timezone_blocked`. */
export function settingsErrorText(
  error: SettingsActionError,
  extra: { detail?: string; blockers?: readonly TimezoneBlocker[] } = {},
): string {
  const text = ERRORS[error];
  if (error === "owner_only")
    return text.replace("{field}", extra.detail === "country" ? "country" : "timezone");
  if (error === "hours_overlap") {
    const day = WEEKDAYS[Number(extra.detail)];
    return day ? text.replace("{day}", day) : text.replace(" on {day}", "");
  }
  if (error === "timezone_blocked") {
    const why = (extra.blockers ?? []).map((b) => BLOCKERS[b]);
    return text.replace(
      "{blockers}",
      why.length > 0 ? `${why.join(", ")}` : "something is still open",
    );
  }
  return text;
}

export const SETTINGS_COPY = {
  title: "Settings",
  intro: "Your restaurant's profile, opening hours and how amounts look.",
  loading: "Loading settings…",
  loadError: {
    title: "We could not load the settings",
    body: "Nothing was changed. Try again in a moment.",
    retry: "Try again",
  },
  errorPrefix: "Error:",
  doneNote: "Saved:",
  profile: {
    title: "Profile",
    name: "Restaurant name",
    description: "Description",
    address: "Address",
    phone: "Phone",
    fieldErrors: {
      name: "Type a name, up to 120 characters.",
      description: "Up to 500 characters, without control characters.",
      address: "Up to 200 characters, without control characters.",
      phone: "Use a phone number like +40 21 555 0101.",
      timezone: "Choose a timezone from the list.",
      country: "Choose a country from the list.",
    } as Record<string, string>,
    phoneHint: "Like +40 21 555 0101",
    timezone: "Timezone",
    country: "Country",
    ownerOnly: "Only an owner can change this.",
    countryChange: (dial: string) =>
      `Phone numbers typed from now on use +${dial}. Numbers already saved are unchanged.`,
    demoNote:
      "This is the demo restaurant: the name, description, address and phone are read-only.",
    save: "Save profile",
    saving: "Saving…",
    saved: "Profile saved.",
  },
  hours: {
    title: "Opening hours",
    intro: "Shown on your public page and used by reservations and the queue.",
    closed: "Closed",
    allDay: "Open all day",
    opens: "Opens",
    closes: "Closes",
    addPeriod: "Add hours",
    removePeriod: "Remove",
    overnight: "Closes after midnight, the next day",
    emptyPeriod: "Opening and closing time must differ.",
    limit: "That is the most opening periods a week can have.",
    note: "Bookings already made stay; check To confirm in Reservations.",
    save: "Save opening hours",
    saving: "Saving…",
    saved: "Opening hours saved.",
    period: (day: string, n: number) => `${day}, period ${n}`,
    dayLegend: (day: string) => day,
  },
  money: {
    title: "How amounts look",
    intro: "Every amount on the public page, POS, kitchen display and bills uses this format.",
    symbol: "Currency symbol",
    position: "Symbol position",
    before: "Before the amount",
    after: "After the amount",
    space: "Space between symbol and amount",
    decimal: "Decimal separator",
    thousands: "Thousands separator",
    comma: "Comma ( , )",
    dot: "Dot ( . )",
    thin: "Space",
    none: "None",
    preview: "Preview",
    currency: "Currency",
    currencyNote: "Set by the platform. Changing it relabels prices without converting.",
    symbolRequired: "Type a symbol, 1 to 8 characters.",
    sameSeparators: "The two separators must differ.",
    save: "Save format",
    saving: "Saving…",
    saved: "Amount format saved.",
  },
} as const;

export const MENU_COPY = {
  title: "Menu",
  tabs: { label: "Parts of the menu", products: "Products", publicPage: "Public page" },
  loading: "Loading the menu…",
  loadError: {
    title: "We could not load the menu",
    body: "Nothing was changed. Try again in a moment.",
    retry: "Try again",
  },
  errorPrefix: "Error:",
  doneNote: "Done:",
  count: (n: number) => (n === 1 ? "1 item" : `${n} items`),
  categories: {
    title: "Categories",
    all: "All",
    filter: "Show category",
    new: "New category",
    drag: (n: string) => `Drag to reorder ${n}`,
    dragging: (n: string, pos: number, of: number) =>
      `Moving ${n}: drop to place it at position ${pos} of ${of}. Drop it on its own tab to cancel.`,
    name: "Category name",
    station: "Prepared at",
    kitchen: "Kitchen",
    bar: "Bar",
    stationNote: "Changing it affects only lines added from now on.",
    add: "Add category",
    save: "Save",
    cancel: "Cancel",
    rename: "Edit category",
    delete: "Delete",
    moveUp: (n: string) => `Move ${n} up`,
    moveDown: (n: string) => `Move ${n} down`,
    saved: (n: string) => `Category ${n} saved.`,
    deleted: (n: string) => `Category ${n} deleted.`,
    moved: (n: string, pos: number, of: number) => `${n} moved to position ${pos} of ${of}.`,
    confirmDelete: (n: string) => `Delete category ${n}?`,
    confirmDeleteBody: "The category is removed. Items must be moved or deleted first.",
    empty: "No categories yet. Add one to start your menu.",
  },
  items: {
    title: "Items",
    search: "Search by name",
    new: "New item",
    edit: "Edit",
    editName: (n: string) => `Edit ${n}`,
    empty: "No items here yet.",
    noMatch: "No item matches your search.",
    chooseCategory: "Add a category first: every item belongs to one.",
    price: "Price",
    category: "Category",
    name: "Name",
    description: "Description",
    available: "Available",
    availableWord: "Available",
    unavailableWord: "Unavailable today",
    availableHint: "The same switch as sold out in the POS.",
    recommended: "Recommended",
    recommendedHint: "Shows a House recommendation badge on the QR menu.",
    recommend: "Recommend",
    recommendedLabel: (n: string) => `Recommended: ${n}`,
    recommendedOn: (n: string) => `${n} is now a house recommendation.`,
    recommendedOff: (n: string) => `${n} is no longer a house recommendation.`,
    allergens: "Allergens",
    dietary: "Dietary",
    priceInvalid: (example: string) => `Type a price like ${example}.`,
    priceTooHigh: "The highest price is 1.000.000,00.",
    descriptionInvalid: "Up to 1000 characters, without control characters.",
    categoryInvalid: "Choose a category from the list.",
    nameRequired: "Type a name.",
    save: "Save item",
    cancel: "Cancel",
    delete: "Delete item",
    deleteTitle: (n: string) => `Delete ${n}?`,
    deleteBody:
      "If this item was ordered before, it is archived instead: hidden from the menu, kept in past orders and bills. Archived items cannot be restored.",
    deleteConfirm: "Delete",
    saved: (n: string) => `${n} saved.`,
    created: (n: string) => `${n} added.`,
    deleted: (n: string) => `Deleted: ${n}.`,
    archived: (n: string) =>
      `Archived (it was ordered before): ${n}. It no longer shows on the menu.`,
    moveUp: (n: string) => `Move ${n} up`,
    moveDown: (n: string) => `Move ${n} down`,
    moved: (n: string, pos: number, of: number) => `${n} moved to position ${pos} of ${of}.`,
    moveNote: "Choose one category to change the order of its items.",
  },
} as const;

/** English UI strings of `/manage/menu/public` (spec 006 AC 13a, 13b). One place. */
export const PUBLIC_MENU_COPY = {
  title: "Menu",
  metaTitle: "Menu on the public page",
  loading: "Loading the public page menu…",
  loadError: {
    title: "We could not load the public page menu",
    body: "Nothing was changed. Try again in a moment.",
    retry: "Try again",
  },
  errorPrefix: "Error:",
  doneNote: "Done:",
  published: "Published. Guests see it now.",
  discarded: "Changes discarded.",
  statusDirty: "Unpublished changes",
  statusClean: "Published on the page",
  publish: "Publish",
  publishing: "Publishing…",
  published_label: "Published",
  discard: "Discard",
  picked: {
    title: "On the public page",
    orderNote: "The order here is the order on the page.",
    counter: (n: number, max: number) => `${n} of ${max}`,
    empty: "No dish picked. Add from the list below, at most four.",
    unavailable: "Unavailable today. Not shown until it is back.",
    moveUp: (n: string) => `Move up: ${n}`,
    moveDown: (n: string) => `Move down: ${n}`,
    remove: "Remove",
    removeLabel: (n: string) => `Remove from the page: ${n}`,
    moved: (n: string, pos: number, of: number) => `${n} moved to position ${pos} of ${of}.`,
    removed: (n: string) => `${n} removed from the page.`,
    added: (n: string) => `${n} added to the page.`,
  },
  add: {
    title: "Add from the menu",
    search: "Search the menu",
    add: "Add",
    addLabel: (n: string) => `Add to the page: ${n}`,
    unavailable: "unavailable today",
    full: "Four dishes are already on the page. Remove one to add another.",
    noMatch: (q: string) => `No product matches "${q}".`,
    allPicked: "Every product is already on the page.",
    noProducts: "The menu has no products yet. Add some on the Products tab.",
  },
  settings: {
    show: "Show the section on the page",
    title: "Section title",
    titleHint: (def: string) => `Up to 30 characters. Blank shows "${def}".`,
    titleTooLong: "At most 30 characters.",
    on: "On",
    off: "Off",
  },
  preview: {
    title: "Preview",
    caption: "How it looks on the public page",
    open: "Open the page",
    newTab: "(opens in a new tab)",
    hidden: 'The section is hidden. The page keeps only the "See the menu" button.',
    none: "Pick at least one dish for the section to appear.",
    allUnavailable: "The picked dishes are unavailable today, so the section does not appear.",
  },
  leave: {
    title: "Leave this page?",
    body: "You have unpublished changes. Leave without publishing?",
    stay: "Stay",
    leave: "Leave",
  },
} as const;
