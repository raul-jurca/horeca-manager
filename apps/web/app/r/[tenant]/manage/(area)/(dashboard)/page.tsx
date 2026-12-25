import type { Metadata } from "next";
import { lowestPlanFor } from "@repo/shared";
import { connection } from "next/server";
import { StatsView, type StatsState, type StatsTab } from "@/components/manage/stats/StatsView";
import { requireManagePage } from "@/lib/auth/require-manage";
import { MANAGE_COPY } from "@/lib/copy/manage";
import { manageNavFor } from "@/lib/domain/manage-nav";
import { isStatsPeriod } from "@/lib/domain/stats/ranges";
import { loadStatsDay, loadStatsRange, type StatsFailure } from "@/lib/manage/stats";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// The layout redirects signed-out visitors, so instant validation cannot render
// this segment (dev-only error). Opt this segment out; the layout is `false` too.
export const instant = false;

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function failed(f: StatsFailure, tab: StatsTab): StatsState {
  if (f.error === "invalid_input") return { kind: "invalid" };
  if (f.error === "not_in_plan") {
    return f.feature === "stats_full" && tab !== "today"
      ? { kind: "locked-full" }
      : { kind: "locked-stats", feature: "stats_basic", plan: f.plan ?? "service" };
  }
  // forbidden or unavailable: the segment's error boundary shows the retry
  throw new Error(`Could not load the dashboard (${f.error})`);
}

/** `/manage`, the dashboard (spec 006 AC 30-35). The period and day come from the URL; the loaders gate the plan. */
export default async function ManagePage({
  params,
  searchParams,
}: PageProps<"/r/[tenant]/manage">) {
  // Supabase's session check reads Date.now(); layouts render in parallel with the page, so it waits for a real
  // request itself (else Next logs "unstable Date.now() while prerendering" for this route).
  await connection();
  const slug = (await params).tenant;
  const gate = await requireManagePage(slug, "menu_admin", { next: "/manage" });
  const sp = await searchParams;
  const period = first(sp.period);
  const tab: StatsTab = period === "week" || period === "month" ? period : "today";

  let state: StatsState;
  if (!gate.features.includes("stats_basic")) {
    // Menu plan: no numbers; the rest of the dashboard (links) still works.
    state = { kind: "locked-stats", feature: "stats_basic", plan: lowestPlanFor("stats_basic") };
  } else if (period === undefined || period === "today") {
    const r = await loadStatsDay(slug, first(sp.day));
    state = r.ok ? { kind: "day", data: r.data } : failed(r, tab);
  } else if (!isStatsPeriod(period)) {
    state = { kind: "invalid" };
  } else {
    const r = await loadStatsRange(slug, period, first(sp.anchor));
    state = r.ok ? { kind: "range", data: r.data } : failed(r, tab);
  }

  const wanted = new Set<string>(["menu", "settings", "staff"]);
  const links = await Promise.all(
    manageNavFor(gate.features)
      .filter((e) => wanted.has(e.key))
      .map(async (e) => ({
        href: await tenantHref(slug, e.path),
        label: MANAGE_COPY.shell.nav[e.key],
      })),
  );
  const qs = new URLSearchParams();
  if (tab !== "today") qs.set("period", tab);
  else if (period === "today") qs.set("period", "today");
  for (const key of ["day", "anchor"] as const) {
    const v = first(sp[key]);
    if (v) qs.set(key, v);
  }
  return (
    <StatsView
      tab={tab}
      state={state}
      links={links}
      currentHref={`?${qs.toString()}`}
      fullPlan={gate.features.includes("stats_full")}
    />
  );
}
