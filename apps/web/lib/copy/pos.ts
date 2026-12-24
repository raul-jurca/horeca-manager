/**
 * English copy for the POS table map and its side panel (roadmap change 2026-12-24: one copy
 * module per feature, components never inline text). Phase 8 makes this depend on the language.
 */

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export const posCopy = {
  title: "POS",
  areasLabel: "Areas",
  live: "Live",
  connecting: "Connecting…",
  offline: "Offline, reconnecting",
  genericError: "Something went wrong. Try again.",

  noTablesTitle: "No tables yet",
  noTablesBody: "This restaurant has no tables set up. They will appear here once they are added.",
  noTablesInArea: "No tables in this area.",
  areaTables: (area: string) => `Tables in ${area}`,
  tablesFallback: "Tables",

  seats: (n: number) => plural(n, "seat"),
  guests: (n: number) => plural(n, "guest"),
  /** Compact guests count for narrow tables; the word stays for screen readers. */
  guestsSrSuffix: (n: number) => (n === 1 ? " guest" : " guests"),
  tableName: (label: string, shape: "square" | "rectangle" | "stool") =>
    `${shape === "stool" ? "Stool" : "Table"} ${label}`,

  summary: {
    label: "Table summary",
    selectPrompt: "Select a table to see its order.",
    forTable: (name: string) => `${name} summary`,
    close: "Close summary",
    guests: "Guests",
    seatedFor: "Seated for",
    items: "Items",
    itemWords: {
      draft: "draft",
      sent: "sent",
      preparing: "preparing",
      ready: "ready",
      served: "served",
    },
    noItems: "None yet",
    noOrder: "No open order.",
    view: "View table",
    continue: "Continue order",
    open: "Open order",
  },
} as const;
