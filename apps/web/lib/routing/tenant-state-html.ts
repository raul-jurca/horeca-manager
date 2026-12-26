const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Seconds a crawler is told to wait before it asks again (spec 009 amendment 3, AC 10): a temporary outage, one day. */
export const TENANT_CLOSED_RETRY_AFTER = "86400";

/** The headers both documents send: never cached, never indexed (AC 10). The 503 adds `Retry-After`. */
export const TENANT_STATE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex",
} as const;

const PAGE_STYLE =
  "margin:0;min-height:100vh;display:flex;font-family:system-ui,sans-serif;background:#f7f5f2;color:#1c1917";
const MAIN_STYLE =
  "margin:0 auto;width:100%;max-width:28rem;display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:16px;padding:24px;text-align:center";
const H1_STYLE =
  "margin:0;font-family:'Instrument Serif',Georgia,serif;font-size:2.75rem;line-height:1.06;font-weight:400;letter-spacing:-0.01em";

function document(title: string, heading: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
</head>
<body style="${PAGE_STYLE}">
<main style="${MAIN_STYLE}">
<h1 style="${H1_STYLE}">${escapeHtml(heading)}</h1>
<p style="margin:0;color:#5a544d">${escapeHtml(body)}</p>
</main>
</body>
</html>`;
}

/**
 * 403 for the staff areas of a deactivated restaurant (spec 009 amendment 3, AC 9): "<Restaurant> is deactivated on
 * this platform. Contact the platform administrator." Plain HTML for the same reason as `accessOffHtml`: the proxy can
 * only set a status by rewriting to a route handler. The name comes from the database and is escaped. It is the only
 * tenant data on the page.
 */
export function tenantOffHtml({ restaurant }: { restaurant: string }): string {
  return document(
    "Restaurant deactivated",
    `${restaurant} is deactivated`,
    `${restaurant} is deactivated on this platform. Contact the platform administrator.`,
  );
}

/**
 * 503 for the public pages of a deactivated restaurant (AC 10): "<Restaurant> is temporarily closed. Online menu,
 * booking and queue are paused." The name is the only tenant data on the page.
 */
export function tenantClosedHtml({ restaurant }: { restaurant: string }): string {
  return document(
    "Temporarily closed",
    `${restaurant} is temporarily closed`,
    `${restaurant} is temporarily closed. Online menu, booking and queue are paused.`,
  );
}
