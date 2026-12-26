/**
 * English copy for the PWA and the offline order queue (spec 007). One module per feature; phase 14 translates it.
 */
function changes(n: number): string {
  return `${n} ${n === 1 ? "change" : "changes"}`;
}

export const pwaCopy = {
  install: {
    button: "Install app",
    iosButton: "Add to Home Screen",
    iosHintTitle: "Add to Home Screen",
    iosHint: "Tap Share, then Add to Home Screen, and open the app from there.",
    close: "Close",
  },
  offline: {
    needsConnection: "Needs a connection",
    full: "Too many unsent changes; reconnect to continue",
    unavailable: "Changes can't be saved on this device. Reconnect to continue.",
    busy: "Sending changes. Try again in a moment.",
    saveFailed: "This change could not be saved on this device. Reconnect to continue.",
    banner: (n: number) => `Offline: ${changes(n)} not sent`,
    replaying: "Back online, sending…",
    signedOut: (n: number) => `Sign in again to send ${changes(n)}`,
    signIn: "Sign in",
    attention: (n: number) => `${changes(n)} ${n === 1 ? "needs" : "need"} attention`,
    review: "Review",
    notSent: "Not sent",
    notSentToKitchen: "Not sent to the kitchen yet",
    opening: "Opening…",
    openingHint: "Opening, not sent yet",
    openOffline: "Open order",
  },
  attention: {
    title: "Needs attention",
    intro: "These changes were not accepted. Nothing is dropped until you choose.",
    retry: "Retry",
    discard: "Discard",
    addToThat: "Add to that order",
    elsewhere: (table: string) => `Table ${table} was opened on another device`,
    older: "Older than 12 hours",
    olderHint: "It was not sent automatically. Retry sends it now.",
    confirmDiscard: (n: number, table: string) =>
      `Discard ${n} ${n === 1 ? "change" : "changes"} for table ${table}?`,
    confirm: "Yes, discard",
    keep: "Keep",
    close: "Close",
    action: {
      openOrder: "Open order",
      addLine: "Add item",
      editLine: "Change item",
      removeLine: "Remove item",
      sendOrder: "Send to the kitchen",
    },
    table: (label: string) => `Table ${label}`,
    serverRefused: "The server did not accept this change.",
  },
  signOut: {
    title: "Unsent changes",
    body: (n: number) =>
      `${n} unsent ${n === 1 ? "change" : "changes"} on this device will be lost if you sign out.`,
    confirm: "Sign out and lose them",
    cancel: "Stay signed in",
  },
} as const;
