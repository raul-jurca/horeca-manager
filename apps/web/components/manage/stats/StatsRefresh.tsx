"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { STATS_COPY } from "@/lib/copy/manage-stats";

const MIN_GAP_MS = 15_000;

/**
 * "Refresh" link and refresh on focus (spec 006 AC 30). A real link to the same URL, so it still works without
 * JavaScript; with it, `router.refresh()` re-runs the page. Focus refreshes are at least 15 seconds apart.
 */
export function StatsRefresh({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [router]);
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        router.refresh();
      }}
      className="focus-ring inline-flex min-h-11 items-center rounded-md px-2 text-body-sm font-medium text-brand-ink underline underline-offset-2"
    >
      {STATS_COPY.refresh}
    </a>
  );
}
