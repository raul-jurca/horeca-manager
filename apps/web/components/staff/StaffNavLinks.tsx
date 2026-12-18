"use client";

import { usePathname } from "next/navigation";
import { StaffNav, type StaffNavItem } from "@/components/ui";

/**
 * Marks the nav item whose href is the visible path or a parent of it.
 * Client-only because the pathname is read in the browser-visible form
 * (`/r/bistro/pos` or `/pos` on a subdomain), which StaffHeader cannot see.
 */
export function StaffNavLinks({ items }: { items: StaffNavItem[] }) {
  const pathname = usePathname();
  const current = items.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  return <StaffNav items={items} current={current?.href} label="Staff areas" />;
}
