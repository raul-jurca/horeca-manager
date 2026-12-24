import { PLAN_NAMES, lowestPlanFor, type Feature } from "@repo/shared";
import { FEATURE_LABELS, PLAN_COPY } from "@/lib/copy/plans";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The token values of `app/globals.css` (docs/design/tokens.json), light and dark. */
const STYLE = `
:root{--canvas:#f7f5f2;--surface:#fff;--line:#e6e1da;--line-strong:#8c847a;--ink:#1c1917;--ink-muted:#5a544d;--brand:#8a1f3d;--brand-hover:#721832;--on-brand:#fff;--brand-soft:#f7e8ec;--brand-ink:#8a1f3d;--focus:#8a1f3d}
@media (prefers-color-scheme:dark){:root{--canvas:#0e0d0c;--surface:#171513;--line:#2a2622;--line-strong:#6e665e;--ink:#f4f1ec;--ink-muted:#aba399;--brand:#be6577;--brand-hover:#cc7b8b;--on-brand:#1a0a10;--brand-soft:#341a20;--brand-ink:#de97a6;--focus:#de97a6}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;font-family:Geist,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:15px;line-height:22px;background:var(--canvas);color:var(--ink)}
main{margin:auto;width:100%;max-width:28rem;padding:24px}
.card{display:flex;flex-direction:column;gap:16px;padding:32px 24px;border:1px solid var(--line);border-radius:20px;background:var(--surface);text-align:center}
h1{margin:0;font-family:"Instrument Serif",Georgia,serif;font-size:2.5rem;line-height:1.08;font-weight:400;letter-spacing:-.01em}
p{margin:0;color:var(--ink-muted)}
.plan{align-self:center;display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:9999px;background:var(--brand-soft);color:var(--brand-ink);font-size:13px;line-height:16px;font-weight:500}
.actions{display:flex;flex-direction:column;gap:12px;margin-top:8px}
a{display:flex;min-height:44px;align-items:center;justify-content:center;padding:0 26px;border-radius:9999px;font-weight:500;text-decoration:none}
a.primary{background:var(--brand);color:var(--on-brand)}
a.primary:hover{background:var(--brand-hover)}
a.secondary{border:1px solid var(--line-strong);color:var(--ink)}
a:focus-visible{outline:none;box-shadow:0 0 0 2px var(--surface),0 0 0 4px var(--focus)}
`;

/**
 * Self-contained 403 document for a locked feature, served by the not-in-plan route handler
 * (the proxy can only set a status by rewriting to a route handler, see gate-tenant.ts, so
 * this is HTML and not a page). It names the feature in plain words and the lowest plan that
 * includes it, and links back to the public page plus, when the member's plan has one, a
 * screen they can use. Inline styles from the design tokens (light, and dark by the OS
 * setting) so it needs no stylesheet and no JS.
 */
export function notInPlanHtml({
  feature,
  home,
  alternative,
}: {
  feature: Feature;
  home: string;
  /** A screen the member's plan includes: its href and label. */
  alternative?: { href: string; label: string } | null;
}): string {
  const plan = lowestPlanFor(feature);
  const label = FEATURE_LABELS[feature];
  const secondary = alternative
    ? `\n<a class="primary" href="${escapeHtml(alternative.href)}">${escapeHtml(alternative.label)}</a>\n<a class="secondary" href="${escapeHtml(home)}">${escapeHtml(PLAN_COPY.lockedBack)}</a>`
    : `\n<a class="primary" href="${escapeHtml(home)}">${escapeHtml(PLAN_COPY.lockedBack)}</a>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(PLAN_COPY.lockedDocTitle(label))}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<div class="card">
<h1>${escapeHtml(PLAN_COPY.lockedTitle)}</h1>
<p>${escapeHtml(PLAN_COPY.lockedBody(label, plan))}</p>
<p class="plan"><span>${escapeHtml(PLAN_COPY.lockedPlanLabel)}:</span> <strong>${escapeHtml(PLAN_NAMES[plan])}</strong></p>
<div class="actions">${secondary}
</div>
</div>
</main>
</body>
</html>`;
}
