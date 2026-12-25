import type { Metadata } from "next";

/**
 * `robots` metadata of a public tenant page (spec 009 amendment 2, M5): a restaurant with no available menu
 * item yet is `noindex`, so search engines do not list an empty page. Once it has one the page is indexable
 * again (the default, so nothing is returned).
 */
export function robotsFor(tenant: { has_menu: boolean }): Pick<Metadata, "robots"> {
  return tenant.has_menu ? {} : { robots: { index: false, follow: false } };
}

/** Text shown in place of the menu while the restaurant has none. */
export const MENU_COMING_SOON = "The menu is coming soon";
