import Link from "next/link";
import type { ManageTableCode } from "@repo/shared";
import { buttonClasses } from "@/components/ui";
import { tableCodesCopy as copy } from "@/lib/copy/guest-request";
import { groupTableCodes } from "@/lib/domain/table-code-groups";
import { ReplaceCodeButton } from "./ReplaceCodeButton";

export type TableCodeRow = ManageTableCode & {
  svg: string;
  svgHref: string;
  pngHref: string;
};

/**
 * The "Table codes" section under the menu code (spec 008 AC 4): one row per table, grouped by area, with the label, a
 * small code, the two downloads and "Replace code"; "Print all" opens the print view. Without the plan feature the
 * section is one line (`planLocked`), and the menu code above stays.
 */
export function TableCodesSection({
  slug,
  rows,
  printHref,
  planLocked,
  formatDate,
}: {
  slug: string;
  rows: TableCodeRow[];
  printHref: string;
  planLocked: boolean;
  formatDate: (iso: string) => string;
}) {
  const heading = (
    <div className="space-y-1">
      <h2 id="table-codes-heading" className="text-title font-semibold text-ink">
        {copy.heading}
      </h2>
      {planLocked ? null : <p className="text-body text-ink-muted">{copy.intro}</p>}
    </div>
  );
  if (planLocked) {
    return (
      <section
        aria-labelledby="table-codes-heading"
        className="space-y-3 border-t border-line pt-6"
      >
        {heading}
        <p className="text-body text-ink-muted" data-testid="table-codes-locked">
          {copy.noPlan}
        </p>
      </section>
    );
  }
  const groups = groupTableCodes(rows);
  return (
    <section aria-labelledby="table-codes-heading" className="space-y-5 border-t border-line pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {heading}
        {rows.length > 0 ? (
          <Link href={printHref} className={buttonClasses({ variant: "outline" })}>
            {copy.printAll}
          </Link>
        ) : null}
      </div>
      {rows.length === 0 ? <p className="text-body text-ink-muted">{copy.empty}</p> : null}
      {groups.map((g) => (
        <div key={g.areaId ?? "none"} className="space-y-2">
          <h3 className="text-body font-semibold text-ink">{g.name ?? copy.noArea}</h3>
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {g.rows.map((r) => (
              <li
                key={r.table_id}
                data-testid="table-code-row"
                data-table-label={r.label}
                className="flex flex-wrap items-center gap-4 px-4 py-3"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- inline data URI, nothing to optimise */}
                <img
                  src={qrDataUri(r.svg)}
                  width={72}
                  height={72}
                  alt={copy.rowAlt(r.label)}
                  className="size-[72px] shrink-0"
                />
                <div className="min-w-32 flex-1">
                  <p className="text-body font-semibold text-ink">{`Table ${r.label}`}</p>
                  {r.replaced_at ? (
                    <p className="text-body-sm text-ink-muted">
                      {copy.replacedAt(formatDate(r.replaced_at))}
                    </p>
                  ) : null}
                </div>
                <ul className="flex flex-wrap items-center gap-2">
                  <li>
                    <a
                      href={r.svgHref}
                      download
                      aria-label={`${copy.svg}: table ${r.label}`}
                      className={buttonClasses({ variant: "outline", size: "sm" })}
                    >
                      {copy.svg}
                    </a>
                  </li>
                  <li>
                    <a
                      href={r.pngHref}
                      download
                      aria-label={`${copy.png}: table ${r.label}`}
                      className={buttonClasses({ variant: "outline", size: "sm" })}
                    >
                      {copy.png}
                    </a>
                  </li>
                  <li>
                    <ReplaceCodeButton slug={slug} tableId={r.table_id} label={r.label} />
                  </li>
                </ul>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** `svg` is the QR document generated on the server, shown as an image (data URI), never injected as markup. */
export function qrDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/**
 * One A6 card of the print view (spec 008 AC 4): the restaurant name, the table label, the code and the line "Scan to
 * call the waiter or ask for the bill". Literal black on white in print (a scanner needs the contrast); see globals.css.
 */
export function TableCodeCard({
  restaurant,
  label,
  svg,
}: {
  restaurant: string;
  label: string;
  svg: string;
}) {
  return (
    <article className="table-card flex flex-col items-center gap-3 rounded-card border border-line bg-surface p-6 text-center">
      <p className="font-serif text-3xl leading-9 text-ink">{restaurant}</p>
      <p className="text-heading font-semibold text-ink">{`Table ${label}`}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- inline data URI, nothing to optimise */}
      <img
        src={qrDataUri(svg)}
        width={240}
        height={240}
        alt={copy.qrAlt(restaurant, label)}
        className="size-60 max-w-full"
      />
      <p className="text-body font-medium text-ink">{copy.scan}</p>
    </article>
  );
}
