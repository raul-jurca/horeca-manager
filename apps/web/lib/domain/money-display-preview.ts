import type { MoneyDisplayInput, TenantMoneyFormat } from "@repo/shared";
import { currencyDecimals, formatMoney } from "@/lib/format/money";

/** The sample amounts of the money display preview (spec 006 AC 8), in major units: 0,50, 42,00 and 1.234,50. */
export const MONEY_DISPLAY_SAMPLES_MAJOR = [0.5, 42, 1234.5] as const;

export type MoneyDisplayPreviewLine = { minor: number; text: string };

/**
 * The sample amounts written with the PROPOSED display settings, using the same formatter as every price in the app
 * (`formatMoney`), so the preview cannot differ from what is saved. The currency is the restaurant's (read-only
 * here) and fixes the number of decimals: a currency without decimals shows 0,50 as 1.
 */
export function previewMoneyDisplay(
  proposed: MoneyDisplayInput,
  currency: string,
): MoneyDisplayPreviewLine[] {
  const factor = 10 ** currencyDecimals(currency);
  const format: TenantMoneyFormat = {
    currency,
    currency_symbol: proposed.symbol,
    symbol_position: proposed.position,
    symbol_space: proposed.space,
    decimal_separator: proposed.decimal_separator,
    thousands_separator: proposed.thousands_separator,
  };
  return MONEY_DISPLAY_SAMPLES_MAJOR.map((major) => {
    const minor = Math.round(major * factor);
    return { minor, text: formatMoney(minor, format) };
  });
}
