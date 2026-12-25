import { PLAN_NAMES, type ActionGroup, type PlanCode } from "@repo/shared";

/** English UI strings of `/manage/activity` and the order timeline (spec 006 amendment 1 AC 8). One place. */
export const ACTIVITY_COPY = {
  title: "Activity",
  intro:
    "Who did what in the restaurant, newest first. Entries are kept for 12 months. Times are in the restaurant's time zone.",
  loading: "Loading the activity…",
  loadError: {
    title: "We couldn't load the activity",
    body: "Something went wrong on our side. Try again in a moment.",
    retry: "Try again",
  },
  invalidFilters: "Those filters aren't valid. Showing the last 7 days again.",
  notInPlan: {
    title: "Not in your plan",
    body: (plan: PlanCode) =>
      `The activity log is included in the ${PLAN_NAMES[plan]} plan and above. You can still use the rest of Admin.`,
  },
  filters: {
    legend: "Filters",
    from: "From",
    to: "To",
    table: "Table",
    allTables: "All tables",
    archived: "(archived)",
    order: "Order number",
    orderHint: "For example 58",
    staff: "Staff member",
    allStaff: "Everyone",
    groups: "What to show",
    groupsHint: "Nothing ticked shows everything.",
    apply: "Apply filters",
    reset: "Reset filters",
    fullPlanOnly: "(Full plan only)",
  },
  groups: {
    orders: "Orders",
    lines: "Lines",
    kitchen: "Kitchen",
    payments: "Payments",
    tables: "Tables",
    bookings: "Bookings",
    queue: "Queue",
  } satisfies Record<ActionGroup, string>,
  list: {
    label: "Activity entries",
    time: "Time",
    table: (label: string) => `Table ${label}`,
    order: (n: number | null) => (n === null ? "Order" : `Order #${n}`),
    orderLink: (n: number | null) =>
      n === null ? "Open the order's history" : `Open the history of order #${n}`,
    attention: "Needs a look",
  },
  empty: {
    title: "No activity for these filters",
    bodyFiltered: "Try a wider date range or fewer filters.",
    body: "Nothing has happened in the last 7 days.",
  },
  more: {
    older: "Load 50 more",
    olderHint: "Older entries",
    newest: "Back to the newest entries",
    pageNote: "You are looking at older entries.",
  },
  timeline: {
    title: (n: number) => `Order #${n}`,
    subtitle: "History of this order, oldest first.",
    back: "Back to activity",
    table: (label: string | null) => (label ? `Table ${label}` : "Table removed"),
    opened: (at: string) => `Opened ${at}`,
    closed: (at: string) => `Closed ${at}`,
    status: { open: "Open", closed: "Closed", cancelled: "Cancelled" },
    truncated: "This order has more than 500 entries. Only the latest 500 are shown.",
    empty: "No entries for this order.",
    notFoundTitle: "Order not found",
    notFoundBody: "This order does not exist in this restaurant, or it was removed.",
    notLinked:
      "Entries written before the log existed are not linked to their order and may be missing here.",
  },
  bill: { link: "History", linkLabel: "Order history (opens Admin)" },
} as const;
