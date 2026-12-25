import type { Feature } from "@repo/shared";
import { featuresForPath } from "./staff-areas";

/**
 * The `/manage` navigation (spec 006 AC 36). Pure: no Next.js imports.
 *
 * THE ONE LIST. Later parts of plan 006 add their entry here when their page exists (Menu, Tables,
 * Staff, Settings, stats on the dashboard, ...). Do not link a page that is not built yet.
 * An entry is shown only when the plan has every feature its route needs (`featuresForPath`, the map the
 * proxy uses), so a link never leads to a 403. Convenience only: the proxy and the page guards decide.
 *
 * `path` is tenant-relative. `key` names the entry: the label comes from `MANAGE_COPY.shell.nav[key]` and the
 * component maps it to an icon. `leavesAdmin` marks a link out of `/manage` (a real navigation to `/pos`
 * revokes the manage token): the nav says so and never prefetches it.
 */
export type ManageNavEntry = {
  path: string;
  key:
    | "dashboard"
    | "menu"
    | "tables"
    | "settings"
    | "staff"
    | "activity"
    | "qr"
    | "reservations"
    | "queue";
  leavesAdmin?: boolean;
};

export const MANAGE_NAV: readonly ManageNavEntry[] = [
  { path: "/manage", key: "dashboard" },
  { path: "/manage/menu", key: "menu" },
  { path: "/manage/tables", key: "tables" },
  { path: "/manage/staff", key: "staff" },
  { path: "/manage/activity", key: "activity" },
  { path: "/manage/qr", key: "qr" },
  { path: "/manage/settings", key: "settings" },
  { path: "/pos/reservations", key: "reservations", leavesAdmin: true },
  { path: "/pos/queue", key: "queue", leavesAdmin: true },
];

/** The entries the plan allows, in order. */
export function manageNavFor(features: readonly Feature[]): ManageNavEntry[] {
  return MANAGE_NAV.filter((e) => featuresForPath(e.path).every((f) => features.includes(f)));
}
