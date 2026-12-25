/**
 * Phone normalisation to E.164 (spec 004 AC 5, plan 004 R8). Pure, no dependency: a small rule set
 * for a handful of countries plus `+` input taken as is. It checks shape, not that a number exists.
 */

type CountryRule = {
  /** Country calling code without "+". */
  code: string;
  /** National trunk prefix dropped from national numbers ("0", or "06" for HU); empty when none. */
  trunk: string;
  /** Allowed digit counts of the national significant number (after the code, without trunk). */
  length: readonly [min: number, max: number];
};

/** ISO 3166-1 alpha-2 to calling code rules. Extend as tenants need more countries. */
export const PHONE_COUNTRIES = {
  RO: { code: "40", trunk: "0", length: [9, 9] },
  MD: { code: "373", trunk: "0", length: [8, 8] },
  BG: { code: "359", trunk: "0", length: [8, 9] },
  HU: { code: "36", trunk: "06", length: [8, 9] },
  PL: { code: "48", trunk: "", length: [9, 9] },
  DE: { code: "49", trunk: "0", length: [7, 11] },
  AT: { code: "43", trunk: "0", length: [4, 13] },
  FR: { code: "33", trunk: "0", length: [9, 9] },
  ES: { code: "34", trunk: "", length: [9, 9] },
  PT: { code: "351", trunk: "", length: [9, 9] },
  IT: { code: "39", trunk: "", length: [6, 11] },
  NL: { code: "31", trunk: "0", length: [9, 9] },
  BE: { code: "32", trunk: "0", length: [8, 9] },
  GR: { code: "30", trunk: "", length: [10, 10] },
  IE: { code: "353", trunk: "0", length: [7, 9] },
  GB: { code: "44", trunk: "0", length: [9, 10] },
} as const satisfies Record<string, CountryRule>;

export type PhoneCountry = keyof typeof PHONE_COUNTRIES;

export type PhoneError =
  "empty" | "invalid_characters" | "unknown_country" | "too_short" | "too_long" | "invalid";

export type NormalizePhoneResult = { ok: true; data: string } | { ok: false; error: PhoneError };

const E164_MIN_DIGITS = 8;
const E164_MAX_DIGITS = 15;

const RULES: readonly CountryRule[] = Object.values(PHONE_COUNTRIES);

/**
 * Normalises `input` (digits, spaces and a leading `+`; `00` also means international) to E.164
 * such as "+40721234567". A number without `+` or `00` is national: the trunk prefix of
 * `defaultCountry` is dropped and its calling code added. `+` numbers keep their country code; for
 * a known country a stray national trunk digit after the code ("+40 0721...") is dropped.
 */
export function normalizePhone(input: string, defaultCountry: string = "RO"): NormalizePhoneResult {
  const raw = input.trim();
  if (raw === "") return { ok: false, error: "empty" };
  if (!/^\+?[\d ]+$/.test(raw)) return { ok: false, error: "invalid_characters" };

  let digits = raw.replace(/[^\d]/g, "");
  if (digits === "") return { ok: false, error: "invalid" };

  let international = raw.startsWith("+");
  if (!international && digits.startsWith("00")) {
    international = true;
    digits = digits.slice(2);
  }

  if (international) {
    if (digits.startsWith("0")) return { ok: false, error: "invalid" };
    const rule = RULES.find((r) => digits.startsWith(r.code));
    if (rule) {
      let national = digits.slice(rule.code.length);
      if (rule.trunk && national.startsWith(rule.trunk))
        national = national.slice(rule.trunk.length);
      digits = rule.code + national;
      return finish(digits, rule);
    }
    return finish(digits, null);
  }

  const rule = (PHONE_COUNTRIES as Record<string, CountryRule>)[defaultCountry.toUpperCase()];
  if (!rule) return { ok: false, error: "unknown_country" };
  let national = digits;
  if (rule.trunk && national.startsWith(rule.trunk)) national = national.slice(rule.trunk.length);
  return finish(rule.code + national, rule);
}

function finish(digits: string, rule: CountryRule | null): NormalizePhoneResult {
  if (digits.length < E164_MIN_DIGITS) return { ok: false, error: "too_short" };
  if (digits.length > E164_MAX_DIGITS) return { ok: false, error: "too_long" };
  if (rule) {
    const n = digits.length - rule.code.length;
    if (n < rule.length[0]) return { ok: false, error: "too_short" };
    if (n > rule.length[1]) return { ok: false, error: "too_long" };
  }
  return { ok: true, data: `+${digits}` };
}
