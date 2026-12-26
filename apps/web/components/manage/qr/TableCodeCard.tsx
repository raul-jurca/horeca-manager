import { tableCodesCopy as copy } from "@/lib/copy/guest-request";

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
