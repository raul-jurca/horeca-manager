/**
 * Who the legal pages name (spec 007 AC 25, Q2), from the environment. All three variables are optional and read
 * when the page is built, so they must be set at build time:
 *
 * - `LEGAL_OPERATOR_NAME`: the operator's name. Absent: "the platform operator".
 * - `LEGAL_CONTACT_EMAIL`: the privacy contact. Absent: the contact line is left out.
 * - `LEGAL_PROCESSORS`: `hosting=...;database=...;email=...`. A missing part is described by its role.
 *
 * Public text, so none of this is a secret. Values are cleaned (no control characters, bounded length) because
 * they end up in a page.
 */
type Env = Readonly<Record<string, string | undefined>>;

export const PROCESSOR_ROLES = ["hosting", "database", "email"] as const;
export type ProcessorRole = (typeof PROCESSOR_ROLES)[number];

export type LegalConfig = {
  /** The operator's name, or null when none is set (the copy then says "the platform operator"). */
  operator: string | null;
  contactEmail: string | null;
  processors: Record<ProcessorRole, string | null>;
};

const MAX = 120;

function clean(value: string | undefined): string | null {
  const v = (value ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return v === "" ? null : [...v].slice(0, MAX).join("");
}

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export function parseProcessors(raw: string | undefined): Record<ProcessorRole, string | null> {
  const out: Record<ProcessorRole, string | null> = { hosting: null, database: null, email: null };
  for (const part of (raw ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    const role = part.slice(0, at).trim().toLowerCase();
    if ((PROCESSOR_ROLES as readonly string[]).includes(role)) {
      out[role as ProcessorRole] = clean(part.slice(at + 1));
    }
  }
  return out;
}

export function readLegalConfig(env: Env = process.env): LegalConfig {
  const email = clean(env.LEGAL_CONTACT_EMAIL);
  return {
    operator: clean(env.LEGAL_OPERATOR_NAME),
    contactEmail: email !== null && EMAIL.test(email) ? email : null,
    processors: parseProcessors(env.LEGAL_PROCESSORS),
  };
}
