import type { QueueErrorCode } from "@repo/shared";

/**
 * English copy for the queue (spec 005): the guest card, join and live pages, the entrance screen, the staff
 * list, the action errors and the push message. One copy module per feature (components never inline text);
 * phase 13 (i18n) localises it.
 */

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "5 min", "1 h", "1 h 15 min": the estimate is a multiple of 5 minutes. */
export function formatWait(minutes: number): string {
  if (minutes <= 0) return "Now";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export const queueCopy = {
  // ---------------------------------------------------------------- guest
  card: {
    title: "Queue now",
    wait: (minutes: number) => `About ${formatWait(minutes)} for 2`,
    waitNow: "A table is free now",
    groups: (n: number) => `${plural(n, "group")} waiting`,
    join: "Join the queue",
  },
  join: {
    title: "Join the queue",
    back: "Back to the restaurant",
    nameLabel: "First name",
    partyLabel: "Party size",
    phoneLabel: "Phone (optional)",
    phoneHint: "Only so staff can call you if you step away",
    areaLabel: "Where would you like to sit?",
    anywhere: "Anywhere",
    notifyLabel: "Notify me when it's my turn",
    submit: "Join the queue",
    submitting: "Joining…",
    demoLabel: "Demo",
    demoText: "nothing is sent",
    demoName: "Alex",
    estimate: (minutes: number) => `Estimated wait: ${formatWait(minutes)}`,
    askStaff: "Ask the staff for the wait",
    askStaffShort: "Ask the staff",
    estimateHeading: "Estimated wait now",
    detailsLegend: "Your details",
    checkingStored: "Looking for your place in the queue",
    submitHint: "You don't have to stand at the door. You can leave the queue at any time.",
    ahead: (n: number) => (n === 0 ? "No groups ahead" : `${plural(n, "group")} ahead`),
    pastClosing: "You may not be seated before closing",
    full: "The queue is full, please ask at the door",
    closed: "The queue is closed",
    notAccepting: "The queue is not accepting guests right now",
    fieldErrors: {
      name: "Enter your first name (up to 30 characters).",
      party: "Enter a party size within the limit.",
      phone: "Enter a valid phone number: digits, spaces and +.",
      area_id: "Pick one of the areas.",
    },
  },
  live: {
    title: "Your place in the queue",
    position: (n: number) => `You are number ${n}`,
    ahead: (n: number) => (n === 0 ? "You are next" : `${plural(n, "group")} ahead of you`),
    estimate: (minutes: number) => `Estimated wait: ${formatWait(minutes)}`,
    askStaff: "Ask the staff for the wait",
    party: (n: number) => plural(n, "guest"),
    joinedAt: (time: string) => `Joined at ${time}`,
    calledTitle: "Your table is ready",
    calledTable: (label: string) => `Table ${label}`,
    calledNoTable: "Please come to the entrance",
    keepOpen: "Keep this page open, we'll show it here",
    pushOn: "We'll send a notification when it's your turn",
    seated: "You have been seated. Enjoy your meal.",
    noShow: "Your table was given to the next group",
    left: "You left the queue",
    removed: "You were removed from the queue",
    expired: "The queue has closed",
    /** An erased entry (spec 007 AC 5): its details are gone. */
    ended: "This place in the queue has ended.",
    menu: "See the menu",
    leave: "Leave the queue",
    leaveConfirm: "Leave the queue? You will lose your place.",
    leaveConfirmYes: "Yes, leave",
    leaveConfirmNo: "Stay",
    leaving: "Leaving…",
    pollError: "Can't refresh right now. Showing the last update.",
    retry: "Try again",
    yourPlace: "your place",
    askStaffShort: "Ask the staff",
    calledHint: "Please come to the entrance.",
    partyLabel: "Party",
    joinedLabel: "Joined at",
    statusLabel: "Status",
    status: {
      waiting: "Waiting",
      called: "Called",
      seated: "Seated",
      no_show: "No-show",
      left: "Left",
      removed: "Removed",
      expired: "Closed",
    } as Record<string, string>,
    linkGone: "This link is no longer valid",
    linkGoneBody: "Check the link, or ask the staff at the door.",
    home: "Back to the restaurant",
    autoRefresh: "This page updates by itself.",
  },
  notify: {
    enable: "Notify me when it's my turn",
    denied: "Notifications are blocked in this browser",
    unsupported: "Notifications are not supported here",
    subscribed: "We'll notify you when it's your turn",
    on: "On",
    off: "Off",
    working: "Turning on…",
    failed: "Notifications could not be turned on. Keep this page open instead.",
    /** iPhone Safari allows Web Push only for a web app added to the Home Screen (spec 007 AC 27). */
    iphoneInstall:
      "To get a notification on iPhone, tap Share, then Add to Home Screen, and open this page from there.",
  },
  screen: {
    title: "Queue",
    calling: "Please come in",
    callingRow: (name: string, party: number, table: string | null) =>
      table ? `${name} · ${party} · table ${table}` : `${name} · ${party}`,
    next: "Next in line",
    wait: (minutes: number) => `Wait: ${formatWait(minutes)}`,
    nobody: "Nobody is waiting",
    nobodyCalled: "Nobody is called right now",
    calledDetail: (party: number, table: string | null) =>
      table ? `${plural(party, "guest")} · table ${table}` : plural(party, "guest"),
    meetHost: "The host is waiting for you at the entrance.",
    party: (n: number) => plural(n, "guest"),
    positionLabel: (n: number) => `Number ${n}`,
    scan: "Scan to join the queue",
    qrAlt: "QR code that opens the queue page",
    waitNow: (minutes: number) =>
      minutes === 0 ? "A table is free now" : `Wait now: ${formatWait(minutes)}`,
    askStaffWait: "Ask the host for the wait",
    reconnecting: "Reconnecting, showing the last update",
    errorTitle: "The queue screen is not available",
    errorBody: "Trying again every few seconds.",
  },
  // ---------------------------------------------------------------- staff
  staff: {
    title: "Queue",
    groups: (n: number) => plural(n, "group"),
    people: (n: number) => plural(n, "person", "people"),
    wait: (minutes: number) => `Wait: ${formatWait(minutes)}`,
    sourceDoor: "At the door",
    sourceOnline: "Online",
    waited: (minutes: number) => `Waited ${minutes} min`,
    calledAt: (time: string) => `Called ${time}`,
    askStaff: "Ask the staff",
    callPhone: (phone: string) => `Call ${phone}`,
    addWalkIn: "Add walk-in",
    showQr: "Show tracking QR",
    call: "Call",
    seat: "Seat",
    noShow: "No-show",
    noShowConfirm: "The group has not been called for long enough. Mark as no-show anyway?",
    remove: "Remove",
    removeReason: "Reason",
    moveUp: "Move up",
    moveDown: "Move down",
    publicScreen: "Public screen",
    reservedAt: (time: string) => `Reserved ${time}`,
    tableOccupied: (label: string) => `Table ${label} is still occupied`,
    pickTable: "Pick a table",
    noFreeTable: "No free table fits this group",
    preview: (position: number, eta: string) => `Position ${position}, ${eta}`,
    sessionError: "Your session ended. Sign in again.",
    settings: {
      title: "Queue settings",
      accepting: "Accepting guests",
      maxWaiting: "Most groups waiting",
      maxParty: "Largest party",
      avgTurn: "Average time at a table (minutes)",
      callTimeout: "Minutes before a no-show",
      save: "Save settings",
      loadFailed: "The queue settings could not load. Reload the page to edit them.",
      saved: "Settings saved",
    },
    sessionLost: "Your session ended. Sign in again.",
    // ---- list, forms and dialogs of /pos/queue (spec 005 AC 7, 10)
    listLabel: "Queue",
    summaryEmpty: "Nobody is waiting",
    nextWait: (minutes: number) =>
      minutes === 0 ? "next table free now" : `next wait ~${formatWait(minutes)}`,
    status: { waiting: "Waiting", called: "Called" },
    groupSize: (n: number) => plural(n, "person", "people"),
    area: (name: string) => `Prefers ${name}`,
    tableOf: (label: string) => `Table ${label}`,
    etaNow: "Table free now",
    positionLabel: (n: number) => `Position ${n}`,
    live: "Live",
    connecting: "Connecting",
    offline: "Offline, refreshing on focus",
    loadError: "The queue could not refresh.",
    retry: "Try again",
    empty: "The queue is empty",
    emptyHint: "Add a walk-in, or wait for guests to join online.",
    busy: "Another change is still running.",
    seatedNoOrder: (label: string) => `Seated at table ${label}.`,
    actionsFor: (name: string) => `Actions for ${name}`,
    moveUpFor: (name: string) => `Move ${name} up`,
    moveDownFor: (name: string) => `Move ${name} down`,
    callFor: (name: string) => `Call ${name}`,
    seatFor: (name: string) => `Seat ${name}`,
    noShowFor: (name: string) => `Mark ${name} as no-show`,
    removeFor: (name: string) => `Remove ${name}`,
    cancel: "Cancel",
    /** Label of a submit button while its action is pending (spec 014 AC 7). */
    pending: "Saving…",
    close: "Close",
    footnote:
      "Estimates come from the tables that free up. Guests who joined online get a notification when you call them.",
    callTitle: (name: string) => `Call ${name}`,
    callBody: "Optionally pick the table you have in mind. The guest sees it on their page.",
    callSubmit: "Call group",
    callNoTable: "No table yet",
    seatTitle: (name: string) => `Seat ${name}`,
    seatBody: "Pick a free table that fits.",
    seatSubmit: "Seat at table",
    tablesLoading: "Loading free tables",
    tableSeats: (n: number) => `${n} seats`,
    tableLegend: "Free tables",
    removeTitle: (name: string) => `Remove ${name}`,
    removeSubmit: "Remove from queue",
    reasonRequired: "Enter a reason.",
    noShowTitle: (name: string) => `No-show: ${name}`,
    noShowSubmit: "Mark no-show anyway",
    walkIn: {
      title: "Add to the queue",
      hint: "For guests at the door.",
      name: "Name",
      namePlaceholder: "What to call them",
      party: "Party size",
      partyLess: "Fewer people",
      partyMore: "More people",
      phone: "Phone (optional)",
      phoneHint: "Only staff see it",
      area: "Where would they like to sit?",
      anywhere: "Anywhere",
      submit: "Add to the queue",
      submitting: "Adding",
      nameInvalid: "Enter a name (up to 30 characters).",
      partyInvalid: (max: number) => `Enter a party size from 1 to ${max}.`,
      added: (name: string) => `${name} was added to the queue.`,
      qrTitle: "Tracking link",
      qrAlt: (name: string) => `QR code to follow ${name}'s place in the queue`,
      qrBody: "The guest scans this to follow their place on their phone.",
      qrNoLink: "The tracking link is not available right now.",
      done: "Done",
    },
    settingsForm: {
      range: (min: number, max: number) => `Enter a whole number from ${min} to ${max}.`,
    },
  },
  // ---------------------------------------------------------------- action errors
  errors: {
    invalid_input: "Some of the values are not valid.",
    forbidden: "Your role is not allowed to do this.",
    not_found: "Not found.",
    queue_closed: "The queue is closed.",
    queue_full: "The queue is full, please ask at the door.",
    limit_reached: "Too many people have joined. Please ask at the door.",
    invalid_transition: "That group can no longer be changed that way.",
    table_unavailable: "That table cannot take this group.",
    table_occupied: "That table is still occupied.",
    too_early: "A no-show can be recorded after the call timeout. Confirm to do it now.",
    invalid_subscription: "This browser's notification settings could not be saved.",
    tenant_deactivated: "This restaurant is temporarily closed.",
    feature_not_in_plan: "Not in your plan.",
    internal: "Something went wrong. Try again.",
    /** The real text carries the minutes (`rateLimitedMessage`); this is the fallback. */
    RATE_LIMITED: "Too many attempts. Try again later.",
  } satisfies Record<QueueErrorCode | "feature_not_in_plan" | "internal" | "RATE_LIMITED", string>,
  /** `queue_closed` and `limit_reached` have a more precise message per detail. */
  errorDetails: {
    queue_closed: {
      not_accepting: "The queue is not accepting guests right now.",
      hours: "The restaurant is closed, so the queue is closed too.",
    },
    limit_reached: {
      phone: "This phone number is already in the queue.",
      rate: "Too many people joined in the last hour. Please ask at the door.",
    },
  } as Record<string, Record<string, string>>,
} as const;

/** The estimate of a waiting group for staff: queueCopy.staff.askStaff (no table fits), queueCopy.staff.etaNow or "~25 min". */
export function staffEtaLabel(minutes: number | null): string {
  if (minutes === null) return queueCopy.staff.askStaff;
  if (minutes === 0) return queueCopy.staff.etaNow;
  return `~${formatWait(minutes)}`;
}

/** The push notification a guest gets when called (rendered at send time from the template and its params). */
export const pushCopy = {
  title: (restaurant: string) => `Your table at ${restaurant} is ready`,
  body: (tableLabel: string | null) =>
    tableLabel ? `Table ${tableLabel}. Please come in.` : "Please come to the entrance.",
};
