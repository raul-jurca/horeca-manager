import type { DietaryCode, OpeningHours, TenantProfile } from "@repo/shared";

type JsonLd = Record<string, unknown>;

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** schema.org RestrictedDiet values for our dietary codes; codes without one (spicy) are omitted. */
const DIET_URL: Partial<Record<DietaryCode, string>> = {
  vegetarian: "https://schema.org/VegetarianDiet",
  vegan: "https://schema.org/VeganDiet",
};

/** Minimal shape needed from a menu; `MenuCategoryWithItems` satisfies it. */
export type MenuJsonLdCategory = {
  name: string;
  items: {
    name: string;
    description: string | null;
    price_minor: number;
    currency: string;
    dietary: readonly DietaryCode[];
  }[];
};

const hhmm = (time: string) => time.slice(0, 5);

/** 1234 -> "12.34" (minor units, two decimals). */
function priceString(minor: number): string {
  const whole = Math.floor(minor / 100);
  return `${whole}.${String(minor % 100).padStart(2, "0")}`;
}

/**
 * schema.org Restaurant. A period that ends after midnight (closes_at <=
 * opens_at) is emitted as-is: schema.org allows `closes` earlier than `opens`
 * for such periods, and it stays attached to the weekday it opened on.
 * Empty optional fields are omitted.
 */
export function restaurantJsonLd(
  profile: Pick<TenantProfile, "name" | "description" | "address" | "phone" | "og_image_url">,
  hours: readonly Pick<OpeningHours, "weekday" | "opens_at" | "closes_at">[],
  menuUrl: string,
  pageUrl?: string,
): JsonLd {
  const out: JsonLd = {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name: profile.name,
  };
  if (profile.description) out.description = profile.description;
  if (profile.address) out.address = { "@type": "PostalAddress", streetAddress: profile.address };
  if (profile.phone) out.telephone = profile.phone;
  if (pageUrl) out.url = pageUrl;
  if (profile.og_image_url) out.image = profile.og_image_url;
  if (hours.length > 0) {
    out.openingHoursSpecification = hours.map((h) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: `https://schema.org/${DAYS[h.weekday]}`,
      opens: hhmm(h.opens_at),
      closes: hhmm(h.closes_at),
    }));
  }
  out.hasMenu = menuUrl;
  return out;
}

/** schema.org Menu with sections and items; prices come from minor units. */
export function menuJsonLd(
  tenant: { name: string },
  categories: readonly MenuJsonLdCategory[],
  menuUrl?: string,
): JsonLd {
  const out: JsonLd = {
    "@context": "https://schema.org",
    "@type": "Menu",
    name: `${tenant.name} menu`,
  };
  if (menuUrl) out.url = menuUrl;
  out.hasMenuSection = categories.map((category) => ({
    "@type": "MenuSection",
    name: category.name,
    hasMenuItem: category.items.map((item) => {
      const entry: JsonLd = { "@type": "MenuItem", name: item.name };
      if (item.description) entry.description = item.description;
      const diets = item.dietary.flatMap((code) => DIET_URL[code] ?? []);
      if (diets.length > 0) entry.suitableForDiet = diets;
      entry.offers = {
        "@type": "Offer",
        price: priceString(item.price_minor),
        priceCurrency: item.currency,
      };
      return entry;
    }),
  }));
  return out;
}

/**
 * JSON for a `<script type="application/ld+json">` body. `<`, `>` and `&` are
 * written as \u escapes so no string can close the script element or start a
 * comment; U+2028/2029 are escaped for older JS parsers. Still valid JSON.
 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
