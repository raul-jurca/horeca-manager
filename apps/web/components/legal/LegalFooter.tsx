import { legalCopy } from "@/lib/copy/legal";
import { siteUrl } from "@/lib/site-url";

const link =
  "focus-ring inline-flex min-h-11 items-center font-medium text-ink-muted underline underline-offset-4";

/**
 * The footer of a restaurant's public pages (spec 007 AC 22): links to `/privacy` and `/terms`. Absolute URLs on the
 * platform host (`NEXT_PUBLIC_SITE_URL`), because a tenant's subdomain does not serve those paths.
 */
export function LegalFooter() {
  const base = siteUrl();
  return (
    <footer className="mx-auto w-full max-w-3xl px-5 py-4 sm:px-8">
      <nav aria-label={legalCopy.navLabel} className="flex flex-wrap gap-x-5 text-body-sm">
        <a href={`${base}/privacy`} className={link}>
          {legalCopy.privacyLink}
        </a>
        <a href={`${base}/terms`} className={link}>
          {legalCopy.termsLink}
        </a>
      </nav>
    </footer>
  );
}
