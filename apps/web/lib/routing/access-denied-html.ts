const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Self-contained 403 document served by the access-denied route handler.
 * Same copy as `ForbiddenView` (the e2e suite asserts it). It is plain HTML
 * because the proxy can only change a status by rewriting to a route handler
 * (a page rewritten from the proxy keeps the streamed 200; see gate-tenant.ts).
 * Hrefs are tenant-relative paths from `tenantHref`; they are escaped anyway.
 */
export function accessDeniedHtml({ home, login }: { home: string; login: string }): string {
  const link =
    "display:flex;min-height:44px;align-items:center;justify-content:center;padding:0 20px;border-radius:8px;font-weight:500;text-decoration:none;";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Access denied</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;font-family:system-ui,sans-serif;color:#171717">
<main style="margin:0 auto;width:100%;max-width:28rem;display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:16px;padding:24px;text-align:center">
<h1 style="margin:0;font-size:1.875rem;font-weight:600;letter-spacing:-0.025em">You don&#39;t have access to this page</h1>
<p style="margin:0;color:#404040">Your account is signed in, but its role cannot open this area. Try another account.</p>
<a href="${escapeHtml(home)}" style="${link}background:#171717;color:#fff">Go to the restaurant page</a>
<a href="${escapeHtml(login)}" style="${link}border:1px solid #a3a3a3;color:#171717">Log in as another user</a>
</main>
</body>
</html>`;
}
