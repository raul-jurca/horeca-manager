const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Self-contained 403 document served by the access-denied route handler.
 * Same copy as `ForbiddenView` (the e2e suite asserts it). It is plain HTML
 * because the proxy can only change a status by rewriting to a route handler
 * (a page rewritten from the proxy keeps the streamed 200; see gate-tenant.ts).
 * Hrefs are tenant-relative paths from `tenantHref`; they are escaped anyway.
 */
export function accessDeniedHtml({
  home,
  login,
  homeLabel = "Go to the restaurant page",
}: {
  home: string;
  login: string;
  /** Text of the first link (the admin area has no restaurant page). */
  homeLabel?: string;
}): string {
  const link =
    "display:flex;min-height:44px;align-items:center;justify-content:center;padding:0 26px;border-radius:9999px;font-weight:500;text-decoration:none;";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Access denied</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;font-family:system-ui,sans-serif;background:#f7f5f2;color:#1c1917">
<main style="margin:0 auto;width:100%;max-width:28rem;display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:16px;padding:24px;text-align:center">
<h1 style="margin:0;font-family:'Instrument Serif',Georgia,serif;font-size:2.75rem;line-height:1.06;font-weight:400;letter-spacing:-0.01em">You don&#39;t have access to this page</h1>
<p style="margin:0;color:#5a544d">Your account is signed in, but its role cannot open this area. Try another account.</p>
<a href="${escapeHtml(home)}" style="${link}background:#8a1f3d;color:#fff">${escapeHtml(homeLabel)}</a>
<a href="${escapeHtml(login)}" style="${link}border:1px solid #8c847a;background:#fff;color:#1c1917">Log in as another user</a>
</main>
</body>
</html>`;
}
