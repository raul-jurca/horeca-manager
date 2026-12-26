import Link from "next/link";
import { legalCopy, LEGAL_LAST_UPDATED, type LegalDocument } from "@/lib/copy/legal";

/**
 * A legal document (spec 007 AC 22, 23): a server-rendered page of plain text with a heading per section. Static;
 * built from the document the copy module returns. Phone first, one column.
 */
export function LegalPage({
  doc,
  other,
}: {
  doc: LegalDocument;
  /** The other legal page, linked from the footer. */
  other: { href: string; label: string };
}) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-8 px-5 py-8 sm:px-8 sm:py-14">
      <Link
        href="/"
        className="focus-ring inline-flex min-h-11 items-center text-body-sm font-medium text-ink-muted underline underline-offset-4"
      >
        {legalCopy.back}
      </Link>
      <header className="space-y-3">
        <h1 className="font-serif text-[42px] leading-[46px] tracking-tight text-ink sm:text-display-lg">
          {doc.title}
        </h1>
        <p className="text-body-sm text-ink-muted">{legalCopy.lastUpdated(LEGAL_LAST_UPDATED)}</p>
        <p className="text-[17px] leading-[26px] text-ink-muted">{doc.intro}</p>
      </header>

      <nav aria-label={legalCopy.onThisPage}>
        <ul className="flex flex-col">
          {doc.sections.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className="focus-ring inline-flex min-h-11 items-center text-body text-brand-ink underline underline-offset-4"
              >
                {s.heading}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      {doc.sections.map((s) => (
        <section
          key={s.id}
          id={s.id}
          aria-labelledby={`${s.id}-h`}
          className="scroll-mt-6 space-y-3"
        >
          <h2 id={`${s.id}-h`} className="text-title font-semibold text-ink">
            {s.heading}
          </h2>
          {s.paragraphs?.map((p) => (
            <p key={p} className="text-body leading-[24px] text-ink">
              {p}
            </p>
          ))}
          {s.items ? (
            <ul className="list-disc space-y-2 pl-5 text-body leading-[24px] text-ink">
              {s.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}

      <footer className="border-t border-line pt-4">
        <nav aria-label={legalCopy.navLabel}>
          <Link
            href={other.href}
            className="focus-ring inline-flex min-h-11 items-center font-medium text-brand-ink underline underline-offset-4"
          >
            {other.label}
          </Link>
        </nav>
      </footer>
    </main>
  );
}
