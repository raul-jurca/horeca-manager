import { PLAN_NAMES, lowestPlanFor, type Feature } from "@repo/shared";
import { FEATURE_LABELS, PLAN_COPY } from "@/lib/copy/plans";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Self-contained 403 document for a locked feature, served by the not-in-plan route handler
 * (the proxy can only set a status by rewriting to a route handler, see gate-tenant.ts). It
 * names the lowest plan that includes the feature and links back. Minimal on purpose: the
 * styled version is P3's. Colours use the `--hm-` token variables with the access-denied
 * document's values as fallback, since no stylesheet is loaded here.
 */
export function notInPlanHtml({ feature, home }: { feature: Feature; home: string }): string {
  const plan = lowestPlanFor(feature);
  const link =
    "display:flex;min-height:44px;align-items:center;justify-content:center;padding:0 26px;border-radius:9999px;font-weight:500;text-decoration:none;";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(PLAN_COPY.lockedTitle)}</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;font-family:system-ui,sans-serif;background:var(--hm-surface,#f7f5f2);color:var(--hm-ink,#1c1917)">
<main style="margin:0 auto;width:100%;max-width:28rem;display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:16px;padding:24px;text-align:center">
<h1 style="margin:0;font-family:'Instrument Serif',Georgia,serif;font-size:2.75rem;line-height:1.06;font-weight:400;letter-spacing:-0.01em">${escapeHtml(PLAN_COPY.lockedTitle)}</h1>
<p style="margin:0;color:var(--hm-ink-muted,#5a544d)">${escapeHtml(PLAN_COPY.lockedBody(FEATURE_LABELS[feature], plan))}</p>
<p style="margin:0;font-weight:600">${escapeHtml(PLAN_NAMES[plan])}</p>
<a href="${escapeHtml(home)}" style="${link}background:var(--hm-brand,#8a1f3d);color:var(--hm-on-brand,#fff)">${escapeHtml(PLAN_COPY.lockedBack)}</a>
</main>
</body>
</html>`;
}
