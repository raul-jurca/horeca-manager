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
    submitting: "Joining",
    demoNotice: "Demo: nothing is sent",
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
    menu: "See the menu",
    leave: "Leave the queue",
    leaveConfirm: "Leave the queue? You will lose your place.",
    leaveConfirmYes: "Yes, leave",
    leaveConfirmNo: "Stay",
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
    working: "Turning on",
    failed: "Notifications could not be turned on. Keep this page open instead.",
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
      saved: "Settings saved",
    },
    sessionLost: "Your session ended. Sign in again.",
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
    feature_not_in_plan: "Not in your plan.",
    internal: "Something went wrong. Try again.",
  } satisfies Record<QueueErrorCode | "feature_not_in_plan" | "internal", string>,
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

/** The push notification a guest gets when called (rendered at send time from the template and its params). */
export const pushCopy = {
  title: (restaurant: string) => `Your table at ${restaurant} is ready`,
  body: (tableLabel: string | null) =>
    tableLabel ? `Table ${tableLabel}. Please come in.` : "Please come to the entrance.",
};
