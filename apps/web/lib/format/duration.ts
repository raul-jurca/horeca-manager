/**
 * Formats an elapsed time in milliseconds for display: "<1 min", "12 min", "1 h 05 min".
 * Display only; the time itself comes from the server. English units for now (phase 8 makes
 * them depend on the user's language); `locale` is the argument the convention asks for and
 * only affects the digits of the minutes padding.
 */
export function formatElapsed(ms: number, locale = "en-GB"): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${new Intl.NumberFormat(locale).format(minutes)} min`;
  const rest = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format(minutes % 60);
  return `${Math.floor(minutes / 60)} h ${rest} min`;
}
