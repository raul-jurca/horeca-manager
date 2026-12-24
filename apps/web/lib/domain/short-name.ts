/**
 * Short form of a staff display name (spec 003 amendment 1, AC 3). Pure: no framework imports.
 *
 * - trims and collapses repeated spaces;
 * - "Andrei Popa" -> "Andrei P."; "Ana Maria Pop" -> "Ana P." (first word + initial of the last);
 * - a single word stays whole: "Andrei";
 * - a missing or blank name (the opener is no longer a member) -> "—".
 */
export const MISSING_NAME = "—";

export function shortName(displayName: string | null | undefined): string {
  const words = (displayName ?? "").trim().split(/\s+/).filter(Boolean);
  const [first] = words;
  if (first === undefined) return MISSING_NAME;
  if (words.length === 1) return first;
  const last = words[words.length - 1] ?? "";
  const initial = Array.from(last)[0]?.toLocaleUpperCase() ?? "";
  return `${first} ${initial}.`;
}
