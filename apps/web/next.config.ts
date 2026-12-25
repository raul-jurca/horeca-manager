import type { NextConfig } from "next";

/**
 * Staff areas must never be framed (clickjacking of the unlock form, Close now, staff actions). Both header
 * forms: `frame-ancestors` for current browsers, `X-Frame-Options` for old ones. Each area has its path form
 * (`/r/<slug>/<area>`) and its subdomain form (`/<area>`, which `proxy.ts` rewrites later: `headers()` matches
 * the URL the browser asked for). `:path*` also matches the bare area. Nothing in the app frames these pages.
 */
const STAFF_AREAS = ["manage", "pos", "account"];
export const STAFF_NO_FRAMING_SOURCES = [
  ...STAFF_AREAS.map((a) => `/r/:tenant/${a}/:path*`),
  ...STAFF_AREAS.map((a) => `/${a}/:path*`),
  "/admin/:path*",
];
export const STAFF_NO_FRAMING_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // forbidden() for 403s (requireMember). Still experimental in Next 16.5.
  experimental: { authInterrupts: true },
  // VAPID signing and payload encryption for the queue's Web Push (spec 005): a Node-only package, loaded at runtime.
  serverExternalPackages: ["web-push"],
  async headers() {
    return [
      ...STAFF_NO_FRAMING_SOURCES.map((source) => ({ source, headers: STAFF_NO_FRAMING_HEADERS })),
      {
        // A service worker script must never sit in a long-lived cache, or an update would not reach the guests.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, max-age=0, must-revalidate" },
          { key: "Content-Type", value: "text/javascript; charset=utf-8" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
