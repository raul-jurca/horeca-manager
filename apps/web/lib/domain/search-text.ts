/** Accent-insensitive search text (spec 006 AC 13a). Pure: no framework imports. */

/**
 * Lower-case and drop accents, so "rata" finds "rață". Works on the decomposed form, so the
 * comma-below and cedilla variants of the Romanian letters (ț / ţ, ș / ş) both reduce to the plain letter.
 */
export function normaliseSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** True when every word of `query` is found in one of the `fields` (blank query: always true). */
export function matchesSearch(fields: readonly string[], query: string): boolean {
  const words = normaliseSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normaliseSearch(fields.join(" "));
  return words.every((w) => haystack.includes(w));
}
