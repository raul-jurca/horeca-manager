import { PHONE_COUNTRIES } from "@repo/shared";

/** The IANA zones the runtime knows, plus UTC (which `Intl.supportedValuesOf` omits): what the profile form offers. */
export function timezoneOptions(): string[] {
  const zones = new Set<string>([...Intl.supportedValuesOf("timeZone"), "UTC"]);
  return [...zones].sort((a, b) => a.localeCompare(b));
}

/** The 16 countries of the phone rules, with their dialling code ("40" for RO), in code order. */
export function countryOptions(): { code: string; dialCode: string }[] {
  return Object.entries(PHONE_COUNTRIES)
    .map(([code, rule]) => ({ code, dialCode: rule.code }))
    .sort((a, b) => a.code.localeCompare(b.code));
}
