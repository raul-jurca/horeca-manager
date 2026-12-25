import { PLAN_NAMES, type PlanCode } from "@repo/shared";

/** English UI strings of the `/manage` dashboard (spec 006 AC 30-35). One place. */
export const STATS_COPY = {
  title: "Dashboard",
  loading: "Loading the dashboard…",
  periodLabel: "Period",
  tabs: { today: "Today", week: "Week", month: "Month" },
  needsFullSr: "(Full plan)",
  prev: { today: "Previous day", week: "Previous 7 days", month: "Previous 30 days" },
  next: { today: "Next day", week: "Next 7 days", month: "Next 30 days" },
  prevShort: "Previous",
  nextShort: "Next",
  nextDisabled: "You are at the latest period",
  today: (label: string) => `Today, ${label}`,
  computedAt: (hhmm: string) => `Computed at ${hhmm}`,
  refresh: "Refresh",
  tablesTitle: "Tables occupied now",
  tablesValue: (occupied: number, total: number) => `${occupied} of ${total}`,
  currencyHeading: (code: string) => `Amounts in ${code}`,
  currenciesNote:
    "This period has more than one currency. Amounts are never added across currencies.",
  kpi: {
    revenue: "Revenue",
    tips: "Tips",
    bills: "Closed bills",
    covers: "Covers",
    avgBill: "Average bill",
    avgCover: "Average per cover",
  },
  hours: {
    title: "Revenue by hour",
    caption: "By the hour the bill was closed, in service-day order.",
    inProgress: "In progress",
    inProgressNote: (span: string) =>
      `The dashed bar is the hour in progress (${span}), still incomplete.`,
    colHour: "Hour",
    colRevenue: "Revenue",
    colBills: "Closed bills",
  },
  days: {
    title: "Revenue by day",
    caption: "One bar per service day; days without a closed bill are zero.",
    colDay: "Day",
    colRevenue: "Revenue",
    colBills: "Closed bills",
  },
  bills: (n: number) => (n === 1 ? "1 closed bill" : `${n} closed bills`),
  chartSummary: (title: string, label: string, value: string) =>
    `${title}. Highest: ${label}, ${value}.`,
  chartEmpty: (title: string) => `${title}. No revenue.`,
  top: {
    title: "Top 5 items",
    unit: "portions sold",
  },
  empty: {
    today: "No closed bills yet today.",
    day: "No closed bills on this day.",
    range: "No closed bills in this period.",
  },
  locked: {
    fullTitle: "On the Full plan",
    fullBody: `Week and month stats are included in the ${PLAN_NAMES.full} plan. Your restaurant is on the ${PLAN_NAMES.service} plan.`,
    notInPlanTitle: "Not in your plan",
    notInPlanBody: (plan: PlanCode) =>
      `Today's numbers are included in the ${PLAN_NAMES[plan]} plan and above. You can still use the rest of Admin.`,
    goTitle: "Go to",
    backToday: "Back to today",
  },
  invalid: {
    title: "That date or period is not valid",
    body: "Go back to today's numbers.",
  },
  loadError: {
    title: "We could not load the dashboard",
    body: "Nothing was changed. Try again in a moment.",
    retry: "Try again",
  },
} as const;
