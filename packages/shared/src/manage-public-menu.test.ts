import { describe, expect, it } from "vitest";
import { MANAGE_ERROR_CODES } from "./constants";
import {
  publicPageMenuAdminViewSchema,
  publicPageMenuSectionSchema,
  publishPublicPageMenuInputSchema,
} from "./schemas";

const id = (n: number) => `21e00000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("public page menu schemas", () => {
  it("publish input: a blank title becomes null, the title is trimmed", () => {
    expect(
      publishPublicPageMenuInputSchema.parse({ shown: true, title: "   ", item_ids: [] }).title,
    ).toBeNull();
    expect(
      publishPublicPageMenuInputSchema.parse({ shown: true, title: " Hi ", item_ids: [] }).title,
    ).toBe("Hi");
    expect(publishPublicPageMenuInputSchema.parse({ shown: true, item_ids: [] }).title).toBeNull();
  });
  it("refuses a title over 30 characters, a fifth dish and duplicates", () => {
    const ok = { shown: true, title: null, item_ids: [id(1)] };
    expect(publishPublicPageMenuInputSchema.safeParse(ok).success).toBe(true);
    expect(
      publishPublicPageMenuInputSchema.safeParse({ ...ok, title: "x".repeat(31) }).success,
    ).toBe(false);
    expect(
      publishPublicPageMenuInputSchema.safeParse({ ...ok, title: "x".repeat(30) }).success,
    ).toBe(true);
    expect(
      publishPublicPageMenuInputSchema.safeParse({ ...ok, item_ids: [1, 2, 3, 4, 5].map(id) })
        .success,
    ).toBe(false);
    expect(
      publishPublicPageMenuInputSchema.safeParse({ ...ok, item_ids: [id(1), id(1)] }).success,
    ).toBe(false);
    expect(publishPublicPageMenuInputSchema.safeParse({ ...ok, shown: null }).success).toBe(false);
  });
  it("parses the section and the admin view as the database returns them", () => {
    const item = {
      id: id(1),
      name: "Burrata",
      description: null,
      price_minor: 3200,
      currency: "RON",
      allergens: ["milk"],
      dietary: ["vegetarian"],
      featured: false,
    };
    expect(
      publicPageMenuSectionSchema.safeParse({ shown: true, title: null, items: [item] }).success,
    ).toBe(true);
    expect(
      publicPageMenuAdminViewSchema.safeParse({
        shown: false,
        title: null,
        updated_at: null,
        items: [{ ...item, available: false, category_id: id(2) }],
      }).success,
    ).toBe(true);
  });
  it("MG009 is the too-many-dishes code", () => {
    expect(MANAGE_ERROR_CODES.too_many_public_dishes).toBe("MG009");
  });
});
