import { legalCopy } from "@/lib/copy/legal";
import { siteUrl } from "@/lib/site-url";

const link =
  "focus-ring inline-flex min-h-11 items-center px-1 font-medium text-brand-ink underline underline-offset-4";

/**
 * The line under the submit button of the booking and the queue join forms (spec 007 AC 24): plain links, not a
 * checkbox, because the legal basis is the visit itself. A Server Component, so the links are absolute URLs on the
 * platform host (`NEXT_PUBLIC_SITE_URL`): a tenant's subdomain does not serve `/privacy`. They open in a new tab, so
 * a half-filled form is not lost.
 */
export function ConsentLine() {
  const base = siteUrl();
  return (
    <p className="text-center text-body-sm text-ink-muted" data-testid="consent-line">
      {legalCopy.formLine}{" "}
      <span className="inline-flex flex-wrap items-center justify-center">
        <a href={`${base}/privacy`} target="_blank" rel="noopener noreferrer" className={link}>
          {legalCopy.privacyLink}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        <span aria-hidden="true">·</span>
        <a href={`${base}/terms`} target="_blank" rel="noopener noreferrer" className={link}>
          {legalCopy.termsLink}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </span>
    </p>
  );
}
