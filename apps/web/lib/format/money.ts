/**
 * Formats an amount in minor units (e.g. bani) as a localised currency string.
 * Romanian leu is shown as "lei" ("42,00 lei", design README); `Intl` would
 * print the ISO code. Other currencies keep their `Intl` form.
 */
export function formatMoney(minor: number, currency: string, locale = "ro-RO"): string {
  const text = new Intl.NumberFormat(locale, { style: "currency", currency }).format(minor / 100);
  return currency === "RON" ? text.replace(/\s?RON$/, "\u00a0lei") : text;
}
