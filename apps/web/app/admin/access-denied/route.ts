import { accessDeniedHtml } from "@/lib/routing/access-denied-html";

// Internal target of proxy.ts for the admin 403 (rewritten to, never linked). A route handler is the
// documented way to answer with a status from a rewrite. Reached directly it is gated like any
// other /admin path, so it tells nothing to a visitor who is not a platform admin.
function respond() {
  const html = accessDeniedHtml({
    home: "/",
    login: "/admin/login",
    homeLabel: "Go to the home page",
  });
  return new Response(html, {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}

export { respond as GET, respond as POST, respond as PUT, respond as PATCH, respond as DELETE };
