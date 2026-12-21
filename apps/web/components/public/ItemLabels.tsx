import { ALLERGENS, DIETARY } from "@repo/shared";
import type { AllergenCode, DietaryCode } from "@repo/shared";

/**
 * Dietary and allergen labels as plain text, in the order of the shared lists.
 * Renders nothing when both are empty (no "none"). Colour is never the signal:
 * every label is words, and the groups have a visible or accessible name.
 */
export function ItemLabels({
  allergens,
  dietary,
  layout = "inline",
}: {
  allergens: readonly AllergenCode[];
  dietary: readonly DietaryCode[];
  /** `inline`: one wrapped line (menu rows). `list`: one name per line (item page). */
  layout?: "inline" | "list";
}) {
  const diets = DIETARY.filter((d) => dietary.includes(d.code));
  const allergenNames = ALLERGENS.filter((a) => allergens.includes(a.code)).map((a) => a.label);
  if (diets.length === 0 && allergenNames.length === 0) return null;

  if (layout === "list") {
    return (
      <div className="space-y-5">
        {diets.length > 0 ? (
          <section aria-labelledby="dietary-heading" className="space-y-2">
            <h2 id="dietary-heading" className="text-heading font-semibold text-ink">
              Dietary
            </h2>
            <ul className="flex flex-wrap gap-2">
              {diets.map((d) => (
                <li
                  key={d.code}
                  className="rounded-pill bg-brand-soft px-3 py-1 text-label font-medium text-brand-ink"
                >
                  {d.label}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {allergenNames.length > 0 ? (
          <section aria-labelledby="allergens-heading" className="space-y-2">
            <h2 id="allergens-heading" className="text-heading font-semibold text-ink">
              Contains allergens
            </h2>
            <ul className="flex flex-wrap gap-2">
              {allergenNames.map((name) => (
                <li
                  key={name}
                  className="rounded-pill bg-surface-sunken px-3 py-1 text-label font-medium text-ink"
                >
                  {name}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-1 text-body-sm text-ink-muted">
      {diets.length > 0 ? (
        <p>
          <span className="sr-only">Dietary: </span>
          <span className="font-medium text-brand-ink">
            {diets.map((d) => d.label).join(" · ")}
          </span>
        </p>
      ) : null}
      {allergenNames.length > 0 ? (
        <p>
          <span className="font-medium text-ink">Contains:</span> {allergenNames.join(", ")}
        </p>
      ) : null}
    </div>
  );
}
