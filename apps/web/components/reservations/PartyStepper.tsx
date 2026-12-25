import { reservationsCopy } from "@/lib/copy/reservations";

const copy = reservationsCopy.book;

const stepButton =
  "focus-ring flex size-12 items-center justify-center rounded-pill text-title text-ink hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-40";

/** Party size, 1 to `max`. The value is announced politely when it changes. */
export function PartyStepper({
  value,
  max,
  onChange,
}: {
  value: number;
  max: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4">
      <span id="party-label" className="font-medium text-ink">
        {copy.partyLabel}
      </span>
      <div
        role="group"
        aria-labelledby="party-label"
        className="inline-flex items-center rounded-pill border border-line-strong bg-surface"
      >
        <button
          type="button"
          aria-label={copy.partyDecrease}
          disabled={value <= 1}
          onClick={() => onChange(value - 1)}
          className={stepButton}
        >
          <span aria-hidden="true">−</span>
        </button>
        <output
          aria-live="polite"
          aria-label={copy.partyValue(value)}
          className="min-w-8 text-center font-medium text-ink tabular-nums"
          data-testid="party-value"
        >
          {value}
        </output>
        <button
          type="button"
          aria-label={copy.partyIncrease}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
          className={stepButton}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
    </div>
  );
}
