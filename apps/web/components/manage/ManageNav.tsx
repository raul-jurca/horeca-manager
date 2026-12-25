"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/components/ui";

export type ManageNavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  note?: string;
  /** `false` for a link out of `/manage` (see `StaffHeader`: a prefetch there would revoke the manage token). */
  prefetch?: boolean;
};

/**
 * Admin navigation. Client-only for the pathname (the visible path is `/r/bistro/manage/qr` or `/manage/qr`
 * on a subdomain, which a Server Component cannot see). Longest href wins, so `/manage/qr` beats `/manage`.
 * A row on a phone, scrolling sideways; a column from `lg`. Every link is at least 44 px tall.
 */
export function ManageNav({ items, label }: { items: ManageNavItem[]; label: string }) {
  const pathname = usePathname();
  const current = items
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label={label}>
      <ul className="relative flex gap-1 -m-1 overflow-x-auto p-1 lg:flex-col lg:overflow-visible">
        {items.map((item) => {
          const active = item.href === current;
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                prefetch={item.prefetch}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-lg px-4 text-body font-medium focus-ring",
                  active
                    ? "bg-brand-soft font-semibold text-brand-ink"
                    : "text-ink-muted hover:bg-surface-sunken hover:text-ink",
                )}
              >
                {item.icon}
                <span className="whitespace-nowrap">{item.label}</span>
                {item.note ? <span className="sr-only">{item.note}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
