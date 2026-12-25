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
