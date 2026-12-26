import tokens from "../../../../docs/design/tokens.json";

/**
 * The two web app manifests (spec 007 AC 26 and 27). Pure: the routes read the tenant, this builds the JSON.
 * The colours come from `docs/design/tokens.json` through the import above, never typed here.
 */

type TokenFile = {
  color: { tokens: { name: string; value: { light: string } }[] };
};

function lightColor(name: string): string {
  const found = (tokens as TokenFile).color.tokens.find((t) => t.name === name);
  if (!found) throw new Error(`Design token "${name}" is missing from docs/design/tokens.json`);
  return found.value.light;
}

/** The browser's address-bar and splash colours: brand for the bar, surface behind the splash icon. */
export const MANIFEST_COLORS = {
  theme: lightColor("brand"),
  background: lightColor("surface"),
} as const;

export const MANIFEST_ICONS = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
] as const;

export type WebManifest = {
  id: string;
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: "standalone";
  theme_color: string;
  background_color: string;
  lang: "en";
  icons: typeof MANIFEST_ICONS;
};

/** The first `max` characters (code points, not UTF-16 units), trimmed. */
export function cutName(name: string, max: number): string {
  return Array.from(name.trim()).slice(0, max).join("").trim();
}

/** `/r/bistro/pos` and `/r/bistro/` on the path form, `/pos` and `/` on the subdomain: both relative to the host. */
export function staffManifest(input: {
  restaurantName: string;
  /** The tenant's `/pos` and base path, as `tenantHref` gives them for the host that asked. */
  posHref: string;
  baseHref: string;
}): WebManifest {
  return {
    id: input.posHref,
    name: `${input.restaurantName} · Staff`,
    short_name: cutName(input.restaurantName, 12),
    start_url: input.posHref,
    scope: input.baseHref.endsWith("/") ? input.baseHref : `${input.baseHref}/`,
    display: "standalone",
    theme_color: MANIFEST_COLORS.theme,
    background_color: MANIFEST_COLORS.background,
    lang: "en",
    icons: MANIFEST_ICONS,
  };
}

/**
 * The guest's manifest (iPhone push needs an installed web app): it starts at the live page itself. The scope is the
 * queue's parent path, because a scope must contain the start URL and the live page has no trailing slash.
 */
export function guestQueueManifest(input: {
  restaurantName: string;
  liveHref: string;
  queueHref: string;
}): WebManifest {
  return {
    id: input.liveHref,
    name: `${input.restaurantName} · Queue`,
    short_name: "Queue",
    start_url: input.liveHref,
    scope: input.queueHref.endsWith("/") ? input.queueHref : `${input.queueHref}/`,
    display: "standalone",
    theme_color: MANIFEST_COLORS.theme,
    background_color: MANIFEST_COLORS.background,
    lang: "en",
    icons: MANIFEST_ICONS,
  };
}

export const MANIFEST_CONTENT_TYPE = "application/manifest+json; charset=utf-8";
