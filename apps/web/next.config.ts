import type { NextConfig } from "next";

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
