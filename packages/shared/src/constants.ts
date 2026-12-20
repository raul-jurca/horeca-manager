import { z } from "zod";

/** Subdomains that can never be a tenant slug. */
export const RESERVED_SUBDOMAINS = ["www", "dashboard", "api", "admin", "app"] as const;

export const reservedSubdomainSchema = z.enum(RESERVED_SUBDOMAINS);

/**
 * EU allergen codes (the 14 declarable allergens), in display order.
 * Must match `menu_items_allergens_valid` in supabase/migrations/20261220000000_public_menu.sql.
 */
export const ALLERGENS = [
  { code: "gluten", label: "Gluten" },
  { code: "crustaceans", label: "Crustaceans" },
  { code: "eggs", label: "Eggs" },
  { code: "fish", label: "Fish" },
  { code: "peanuts", label: "Peanuts" },
  { code: "soybeans", label: "Soybeans" },
  { code: "milk", label: "Milk" },
  { code: "nuts", label: "Tree nuts" },
  { code: "celery", label: "Celery" },
  { code: "mustard", label: "Mustard" },
  { code: "sesame", label: "Sesame" },
  { code: "sulphites", label: "Sulphites" },
  { code: "lupin", label: "Lupin" },
  { code: "molluscs", label: "Molluscs" },
] as const;
export type AllergenCode = (typeof ALLERGENS)[number]["code"];

/** Dietary labels, in display order. Must match `menu_items_dietary_valid`. */
export const DIETARY = [
  { code: "vegetarian", label: "Vegetarian" },
  { code: "vegan", label: "Vegan" },
  { code: "spicy", label: "Spicy" },
] as const;
export type DietaryCode = (typeof DIETARY)[number]["code"];
