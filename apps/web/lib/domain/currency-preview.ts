import { ISO_4217_CODES, type TenantMoneyFormat } from "@repo/shared";
import { currencyDecimals, formatMoney } from "@/lib/format/money";

/** Amounts shown in the currency preview, in major units: zero, a typical price, a large total. */
export const PREVIEW_AMOUNTS_MAJOR = [0, 12.5, 1234567.89] as const;

const KNOWN = new Set<string>(ISO_4217_CODES);

/** What was typed into the currency field, normalised: trimmed and upper-cased. */
export function normalizeCurrencyInput(text: string): string {
  return text.trim().toUpperCase();
}

/** True when `code` (already normalised) is on the allow-list the database accepts. */
export function isKnownCurrency(code: string): boolean {
  return KNOWN.has(code);
}

/**
 * The preview lines for a new currency: 0, 12.50 and 1 234 567.89 formatted with the restaurant's
 * current symbol position, spacing and separators, and the ISO code as the symbol (spec 009 amendment
 * 1 point 4). The decimals come from the new currency (JPY has none, so 12.50 shows as 13).
 */
export function previewMoney(
  format: Omit<TenantMoneyFormat, "currency" | "currency_symbol">,
  currency: string,
): string[] {
  const factor = 10 ** currencyDecimals(currency);
  const preview: TenantMoneyFormat = { ...format, currency, currency_symbol: currency };
  return PREVIEW_AMOUNTS_MAJOR.map((major) => formatMoney(Math.round(major * factor), preview));
}
