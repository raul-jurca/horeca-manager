"use client";

import Link from "next/link";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";

export type TabItem = {
  id: string;
  label: string;
  /** Shown after the label, for example a lock icon with an `sr-only` "(Full plan)". */
  suffix?: ReactNode;
};

const listClass = "flex gap-0.5 rounded-pill border border-line bg-surface p-1";
const tabClass = (current: boolean) =>
  cn(
    "focus-ring inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-pill px-4 text-label font-medium whitespace-nowrap",
    "disabled:cursor-not-allowed disabled:opacity-50",
    current ? "bg-brand text-on-brand" : "text-ink-muted hover:bg-surface-sunken",
  );

export type LinkTabsProps = {
  /** Names the navigation landmark. */
  label: string;
  items: readonly (TabItem & { href: string; prefetch?: boolean })[];
  /** The `id` of the item that matches the URL; it gets `aria-current="page"`. */
  active: string;
  className?: string;
};

/** Tabs that are links, for state kept in the URL (`?tab=`). A `<nav>` with `aria-current="page"`. */
export function LinkTabs({ label, items, active, className }: LinkTabsProps) {
  return (
    <nav aria-label={label} className={className}>
      <ul className={listClass}>
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href}
              prefetch={item.prefetch}
              aria-current={item.id === active ? "page" : undefined}
              className={tabClass(item.id === active)}
            >
              {item.label}
              {item.suffix}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export type TabsProps = {
  /** Names the tablist. */
  label: string;
  items: readonly (TabItem & { disabled?: boolean })[];
  /** Controlled selection. */
  value?: string;
  /** Uncontrolled initial selection; defaults to the first enabled tab. */
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  /**
   * Panel content per tab id. The active one is rendered as `role="tabpanel"` and wired with `aria-controls` /
   * `aria-labelledby`. Leave it out to render your own content from `onValueChange`.
   */
  panels?: Record<string, ReactNode>;
  className?: string;
};

/**
 * Tabs that switch content in place (local state): `tablist` / `tab` / `aria-selected`, one tab stop, and the
 * arrow keys (plus Home and End) move and select. For state in the URL use `LinkTabs`.
 */
export function Tabs({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  panels,
  className,
}: TabsProps) {
  const base = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const firstEnabled = items.find((i) => !i.disabled)?.id ?? "";
  const [inner, setInner] = useState(defaultValue ?? firstEnabled);
  const current = value ?? inner;

  function select(id: string) {
    if (value === undefined) setInner(id);
    onValueChange?.(id);
    refs.current[id]?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const enabled = items.filter((i) => !i.disabled);
    const at = enabled.findIndex((i) => i.id === current);
    let next: number;
    if (e.key === "ArrowRight") next = (at + 1) % enabled.length;
    else if (e.key === "ArrowLeft") next = (at - 1 + enabled.length) % enabled.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = enabled.length - 1;
    else return;
    e.preventDefault();
    const target = enabled[next];
    if (target) select(target.id);
  }

  return (
    <div className={className}>
      <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={listClass}>
        {items.map((item) => {
          const selected = item.id === current;
          return (
            <button
              key={item.id}
              ref={(el) => {
                refs.current[item.id] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={panels ? `${base}-panel-${item.id}` : undefined}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => select(item.id)}
              className={tabClass(selected)}
            >
              {item.label}
              {item.suffix}
            </button>
          );
        })}
      </div>
      {panels ? (
        <div
          role="tabpanel"
          id={`${base}-panel-${current}`}
          aria-labelledby={`${base}-tab-${current}`}
          tabIndex={0}
          className="focus-ring mt-4"
        >
          {panels[current]}
        </div>
      ) : null}
    </div>
  );
}
