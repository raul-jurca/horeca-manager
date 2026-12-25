"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { QR_OPTIONS } from "@/lib/qr/options";

/**
 * A QR code for `url`, drawn in the browser: the private tracking link of a new walk-in is returned once by the
 * Server Action and never leaves this page. Same library and options as the menu QR (spec 002, `lib/qr`), kept
 * literal black on white so a dark theme never inverts it. Shown as an image (data URI), never as markup.
 */
export function TrackingQr({ url, alt, size = 256 }: { url: string; alt: string; size?: number }) {
  const [state, setState] = useState<{ url: string; src: string | null } | null>(null);
  useEffect(() => {
    let stale = false;
    QRCode.toString(url, { ...QR_OPTIONS, type: "svg" }).then(
      (svg) => {
        if (!stale) setState({ url, src: `data:image/svg+xml;base64,${btoa(svg)}` });
      },
      () => {
        if (!stale) setState({ url, src: null });
      },
    );
    return () => {
      stale = true;
    };
  }, [url]);
  const current = state?.url === url ? state : null;
  if (!current?.src) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className="block animate-pulse rounded-md bg-line"
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- inline data URI, nothing to optimise
    <img src={current.src} width={size} height={size} alt={alt} className="max-w-full" />
  );
}
