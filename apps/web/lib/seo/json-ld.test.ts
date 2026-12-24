import { describe, expect, it } from "vitest";
import { menuJsonLd, restaurantJsonLd, serializeJsonLd, type MenuJsonLdCategory } from "./json-ld";

const profile = {
  name: "Bistro",
  description: "Cozy place",
  address: "Str. Lipscani 1, Bucuresti",
  phone: "+40 21 123 4567",
  og_image_url: null,
};

describe("restaurantJsonLd", () => {
  it("builds a Restaurant with hours, including a past-midnight period", () => {
    const ld = restaurantJsonLd(
      profile,
      [
        { weekday: 0, opens_at: "09:00:00", closes_at: "22:00:00" },
        { weekday: 4, opens_at: "18:00", closes_at: "02:00" },
      ],
      "https://example.com/r/bistro/menu",
      "https://example.com/r/bistro",
    );
    expect(ld).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Restaurant",
      name: "Bistro",
      description: "Cozy place",
      telephone: "+40 21 123 4567",
      url: "https://example.com/r/bistro",
      hasMenu: "https://example.com/r/bistro/menu",
      address: { "@type": "PostalAddress", streetAddress: "Str. Lipscani 1, Bucuresti" },
      openingHoursSpecification: [
        { dayOfWeek: "https://schema.org/Monday", opens: "09:00", closes: "22:00" },
        { dayOfWeek: "https://schema.org/Friday", opens: "18:00", closes: "02:00" },
      ],
    });
  });

  it("omits empty optional fields and an empty hours list", () => {
    const ld = restaurantJsonLd(
      { name: "Bar", description: null, address: null, phone: null, og_image_url: null },
      [],
      "https://example.com/r/bar/menu",
    );
    expect(Object.keys(ld).sort()).toEqual(["@context", "@type", "hasMenu", "name"]);
  });

  it("maps Sunday (6) correctly", () => {
    const ld = restaurantJsonLd(
      profile,
      [{ weekday: 6, opens_at: "10:00", closes_at: "20:00" }],
      "u",
    );
    expect(JSON.stringify(ld)).toContain("https://schema.org/Sunday");
  });
});

describe("menuJsonLd", () => {
  const categories: MenuJsonLdCategory[] = [
    {
      name: "Mains",
      items: [
        {
          name: "Veggie bowl",
          description: "Fresh",
          price_minor: 4250,
          currency: "RON",
          dietary: ["vegan", "vegetarian", "spicy"],
        },
        { name: "Soup", description: null, price_minor: 905, currency: "RON", dietary: ["spicy"] },
        { name: "Water", description: null, price_minor: 0, currency: "RON", dietary: [] },
      ],
    },
    { name: "Empty", items: [] },
  ];
  const ld = menuJsonLd({ name: "Bistro" }, categories) as {
    hasMenuSection: { name: string; hasMenuItem: Record<string, unknown>[] }[];
  };

  it("nests sections and items", () => {
    expect(ld).toMatchObject({ "@type": "Menu", name: "Bistro menu" });
    expect(ld.hasMenuSection.map((s) => s.name)).toEqual(["Mains", "Empty"]);
    expect(ld.hasMenuSection[1]?.hasMenuItem).toEqual([]);
  });

  it("formats prices from minor units", () => {
    const items = ld.hasMenuSection[0]!.hasMenuItem;
    expect(items[0]?.offers).toEqual({ "@type": "Offer", price: "42.50", priceCurrency: "RON" });
    expect(items[1]?.offers).toMatchObject({ price: "9.05" });
    expect(items[2]?.offers).toMatchObject({ price: "0.00" });
  });

  it("uses the currency's decimals and keeps the item's currency code", () => {
    const out = menuJsonLd({ name: "Sushi" }, [
      {
        name: "Mains",
        items: [
          { name: "Set", description: null, price_minor: 1200, currency: "JPY", dietary: [] },
        ],
      },
    ]) as unknown as typeof ld;
    expect(out.hasMenuSection[0]!.hasMenuItem[0]?.offers).toEqual({
      "@type": "Offer",
      price: "1200",
      priceCurrency: "JPY",
    });
  });

  it("maps dietary codes to schema.org diets and drops unmapped ones", () => {
    const items = ld.hasMenuSection[0]!.hasMenuItem;
    expect(items[0]?.suitableForDiet).toEqual([
      "https://schema.org/VeganDiet",
      "https://schema.org/VegetarianDiet",
    ]);
    expect(items[1]).not.toHaveProperty("suitableForDiet");
    expect(items[1]).not.toHaveProperty("description");
  });
});

describe("serializeJsonLd", () => {
  it("escapes characters that could break out of a script element", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script> & <!-- \u2028\u2029" });
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(out).toContain("\\u003c/script\\u003e");
  });

  it("round-trips to the same value", () => {
    const value = { a: "</script> & x\u2028", b: [1, { c: ">" }] };
    expect(JSON.parse(serializeJsonLd(value))).toEqual(value);
  });
});
