/** Formats an amount in minor units (e.g. bani) as a localised currency string. */
export function formatMoney(minor: number, currency: string, locale = "ro-RO"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(minor / 100);
}
