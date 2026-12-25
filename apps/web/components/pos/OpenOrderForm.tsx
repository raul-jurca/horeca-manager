"use client";

import { useId, useState, type FormEvent } from "react";
import { FieldError, Label, PendingButton } from "@/components/ui";

/** Free table: guest count (defaults to the table's seats) and "Open order". */
export function OpenOrderForm({
  seats,
  busy,
  onOpen,
}: {
  seats: number;
  busy: boolean;
  onOpen: (guestCount: number) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(String(Math.min(seats, 99)));
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 99) {
      setError("Enter a guest count from 1 to 99.");
      return;
    }
    setError(null);
    onOpen(n);
  }

  return (
    <form
      onSubmit={submit}
      className="flex max-w-sm flex-col gap-4 rounded-card border border-line bg-surface p-6"
    >
      <h2 className="text-heading font-semibold text-ink">This table is free</h2>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>Guests</Label>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={99}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="tn min-h-12 rounded-field border border-line-strong bg-surface px-4 text-base text-ink focus-ring [--focus-gap:var(--hm-surface)]"
        />
        <FieldError id={`${id}-error`}>{error}</FieldError>
      </div>
      <PendingButton type="submit" pending={busy} pendingLabel="Opening…">
        Open order
      </PendingButton>
    </form>
  );
}
