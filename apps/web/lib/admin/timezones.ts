/** The default timezone of a new restaurant (spec 009 amendment 2, AC 13). */
export const DEFAULT_TIMEZONE = "Europe/Bucharest";

/**
 * The timezones the admin can pick: `Region/City` names from the runtime's IANA list, plus UTC. Never the
 * `Etc/` aliases or abbreviations, which the database refuses. Sorted. Compute on the server and pass the
 * list down: the server and the browser may know different zones.
 */
export function adminTimezones(): string[] {
  const zones = Intl.supportedValuesOf("timeZone").filter(
    (z) => /^[A-Za-z]+\/[A-Za-z0-9_+/-]+$/.test(z) && !/^(Etc|posix|right|SystemV)\//.test(z),
  );
  return [...new Set([...zones, "UTC"])].sort((a, b) => a.localeCompare(b));
}
