import type { TenantMoneyFormat } from "@repo/shared";

/*
 * Money display (spec 009a). The format belongs to the tenant, never to the viewer's locale: amounts
 * are built by hand from the tenant's separators, symbol and position. Only the number of decimals
 * comes from `Intl`, because it is a property of the currency. Pure: no framework imports.
 */

const NBSP = "\u00a0";
const decimalsCache = new Map<string, number>();

/** Decimals of a currency's minor unit (RON 2, JPY 0, KWD 3), from `Intl`. Falls back to 2. */
export function currencyDecimals(currency: string): number {
  const known = decimalsCache.get(currency);
  if (known !== undefined) return known;
  let digits = 2;
  try {
    digits =
      new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    // a code Intl rejects: keep two decimals
  }
  decimalsCache.set(currency, digits);
  return digits;
}

/**
 * The digits of `minor` (a non-negative integer) as "1<thousands>234<decimal>50". The thousands
 * separator may be empty ("no separator").
 */
function formatNumber(
  minor: number,
  decimals: number,
  fmt: Pick<TenantMoneyFormat, "decimal_separator" | "thousands_separator">,
): string {
  const digits = String(minor).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals);
  const grouped = fmt.thousands_separator
    ? whole.replace(/\B(?=(\d{3})+$)/g, fmt.thousands_separator)
    : whole;
  return decimals > 0 ? `${grouped}${fmt.decimal_separator}${fraction}` : grouped;
}

/**
 * Format an amount in minor units with the tenant's format: "42,00 lei", "€ 1,234.50".
 *
 * `currency` is the currency of the amount when it can differ from the tenant's (an old order, a
 * line taken before a currency change). Then the tenant's separators and position still apply, but
 * the symbol is that currency's ISO code and the decimals are that currency's ("42,00 RON" while the
 * tenant uses EUR). A negative amount has a leading minus sign.
 */
export function formatMoney(minor: number, format: TenantMoneyFormat, currency?: string): string {
  const code = currency ?? format.currency;
  const symbol = code === format.currency ? format.currency_symbol : code;
  const whole = Math.round(Math.abs(minor)); // minor is an integer; rounding only guards a bad caller
  const number = formatNumber(whole, currencyDecimals(code), format);
  const gap = format.symbol_space ? NBSP : "";
  const text =
    format.symbol_position === "prefix" ? `${symbol}${gap}${number}` : `${number}${gap}${symbol}`;
  return minor < 0 && whole > 0 ? `-${text}` : text;
}

/** The amount as a plain decimal with a dot ("12.34", "1200" for a 0-decimal currency): JSON-LD, inputs. */
export function plainDecimal(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const digits = String(Math.abs(minor)).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const text = decimals > 0 ? `${whole}.${digits.slice(digits.length - decimals)}` : whole;
  return minor < 0 ? `-${text}` : text;
}

export type ParsedMoney = { ok: true; minor: number } | { ok: false };

/**
 * Parse what a person typed into a money field ("14,00", "14", "1.234,5"), using the tenant's
 * separators and the currency's decimals. Returns minor units, or `{ ok: false }` for anything else:
 * empty, a minus sign, letters, two decimal separators, more decimals than the currency has,
 * a decimal separator for a 0-decimal currency, or a thousands separator in the wrong place.
 * Spaces around the text are ignored. It is meant for submit time (a trailing separator, "14,", is
 * rejected), not for every keystroke. Range limits (tip cap, int4) are the caller's.
 */
export function parseMoneyInput(
  text: string,
  format: Pick<TenantMoneyFormat, "decimal_separator" | "thousands_separator">,
  currency: string,
): ParsedMoney {
  const decimals = currencyDecimals(currency);
  const input = text.trim();
  const sep = format.decimal_separator;
  const group = format.thousands_separator;
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const [wholePart, fractionPart, ...extra] = input.split(sep);
  if (extra.length > 0 || wholePart === undefined || wholePart === "") return { ok: false };
  if (fractionPart !== undefined && (decimals === 0 || !/^\d+$/.test(fractionPart))) {
    return { ok: false };
  }
  if (fractionPart !== undefined && fractionPart.length > decimals) return { ok: false };

  let whole: string;
  if (/^\d+$/.test(wholePart)) {
    whole = wholePart;
  } else if (group !== "" && new RegExp(`^\\d{1,3}(${escape(group)}\\d{3})+$`).test(wholePart)) {
    whole = wholePart.split(group).join("");
  } else if (group === NBSP && new RegExp(`^\\d{1,3}( \\d{3})+$`).test(wholePart)) {
    whole = wholePart.replaceAll(" ", ""); // a keyboard space stands for the non-breaking one
  } else {
    return { ok: false };
  }

  const minor = Number(whole + (fractionPart ?? "").padEnd(decimals, "0"));
  return Number.isSafeInteger(minor) ? { ok: true, minor } : { ok: false };
}
