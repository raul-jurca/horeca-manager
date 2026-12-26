import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "./cn";

export type StaffNavItem = {
  href: string;
  label: string;
  icon?: ReactNode;
  /** After the label: a count badge (spec 008). Provide its own accessible name. */
  badge?: ReactNode;
  /** `false` turns the link prefetch off (default: Next.js decides). */
  prefetch?: boolean;
};

/**
 * Pill navigation for staff screens. Server Component: the caller passes the
 * current item's `href` as `current` (no client-side pathname hook).
 */
export function StaffNav({
  items,
  current,
  label = "Staff",
}: {
  items: StaffNavItem[];
  current?: string;
  label?: string;
}) {
  return (
    <nav
      aria-label={label}
      className="max-w-full overflow-x-auto rounded-pill border border-line bg-surface p-2"
    >
      <ul className="flex items-center gap-0.5">
        {items.map((item) => {
          const active = item.href === current;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                prefetch={item.prefetch}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex min-h-11 items-center gap-1.5 rounded-pill px-2.5 text-body font-medium",
                  "focus-ring",
                  active
                    ? "bg-ink font-semibold text-canvas"
                    : "text-ink-muted hover:bg-surface-sunken",
                )}
              >
                {item.icon}
                {item.label}
                {item.badge}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Staff header shell: restaurant name (serif), nav slot, actions slot. */
export function TopBar({
  title,
  nav,
  actions,
}: {
  title: string;
  nav?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line bg-canvas px-6 py-4">
      <p className="flex-1 font-serif text-3xl leading-10 text-ink">{title}</p>
      {nav}
      <div className="flex flex-1 items-center justify-end gap-3">{actions}</div>
    </header>
  );
}
