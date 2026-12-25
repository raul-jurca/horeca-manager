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
 * `path` is tenant-relative. `icon` is a key the component maps to an icon. `leavesAdmin` marks a link out of
 * `/manage` (it is a real navigation to `/pos`, which revokes the manage token): the nav says so.
 */
export type ManageNavEntry = {
  path: string;
  label: string;
  icon: "dashboard" | "qr" | "reservations" | "queue";
  leavesAdmin?: boolean;
};

export const MANAGE_NAV: readonly ManageNavEntry[] = [
  { path: "/manage", label: "Dashboard", icon: "dashboard" },
  { path: "/manage/qr", label: "QR code", icon: "qr" },
  {
    path: "/pos/reservations",
    label: "Reservation settings",
    icon: "reservations",
    leavesAdmin: true,
  },
  { path: "/pos/queue", label: "Queue settings", icon: "queue", leavesAdmin: true },
  // TODO (plan 006, later parts): Menu, Tables, Staff, Settings.
];

/** The entries the plan allows, in order. */
export function manageNavFor(features: readonly Feature[]): ManageNavEntry[] {
  return MANAGE_NAV.filter((e) => featuresForPath(e.path).every((f) => features.includes(f)));
}
