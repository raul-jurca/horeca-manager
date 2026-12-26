import { buttonClasses } from "@/components/ui";
import { PrintButton } from "./PrintButton";

/**
 * QR code card for the manager. The `qr-print-card` block is the only thing
 * printed (A6, see globals.css); the URL and the buttons are screen-only.
 * `svg` is the QR document generated on the server; it is shown as an image
 * (data URI), so it is never injected as markup. The code keeps its own white
 * background, so dark theme cannot invert it.
 */
export function QrCard({
  name,
  menuUrl,
  svg,
  svgHref,
  pngHref,
}: {
  name: string;
  menuUrl: string;
  svg: string;
  svgHref: string;
  pngHref: string;
}) {
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  return (
    <div className="grid gap-8 md:grid-cols-[auto_1fr] md:items-start">
      <div className="qr-print-card mx-auto flex w-full max-w-sm flex-col items-center gap-4 rounded-card border border-line bg-surface p-6 text-center">
        <p className="font-serif text-3xl leading-9 text-ink">{name}</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- inline data URI, nothing to optimise */}
        <img
          src={src}
          width={288}
          height={288}
          alt={`QR code that opens the menu of ${name}`}
          className="size-72 max-w-full"
        />
        <p className="text-heading font-semibold text-ink">Scan for the menu</p>
      </div>
      <div className="space-y-4">
        <div className="space-y-1">
          <p className="text-body-sm font-medium text-ink-muted">Menu address</p>
          <p className="font-mono text-body break-all text-ink">{menuUrl}</p>
        </div>
        <ul className="flex flex-wrap gap-3">
          <li>
            <a
              href={svgHref}
              download="menu-qr.svg"
              aria-label="Download SVG: menu code"
              className={buttonClasses({ variant: "outline" })}
            >
              Download SVG
            </a>
          </li>
          <li>
            <a
              href={pngHref}
              download="menu-qr.png"
              aria-label="Download PNG: menu code"
              className={buttonClasses({ variant: "outline" })}
            >
              Download PNG
            </a>
          </li>
          <li>
            <PrintButton />
          </li>
        </ul>
        <p className="text-body-sm text-ink-muted">
          The PNG is 1024 px wide. Printing makes one A6 card with the name and the code.
        </p>
      </div>
    </div>
  );
}
