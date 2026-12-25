/** "House recommendation" (spec 006 AC 10): a star icon and words, never colour alone. */
export function RecommendedBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-accent-soft px-2 py-0.5 text-label font-medium text-accent-ink">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        aria-hidden="true"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      >
        <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
      </svg>
      House recommendation
    </span>
  );
}
