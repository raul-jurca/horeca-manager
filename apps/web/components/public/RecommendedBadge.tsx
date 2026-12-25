import { StarIcon } from "@/components/ui";

/** "House recommendation" (spec 006 AC 10): a star icon and words, never colour alone. */
export function RecommendedBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-accent-soft px-2 py-0.5 text-label font-medium text-accent-ink">
      <StarIcon size={14} filled />
      House recommendation
    </span>
  );
}
