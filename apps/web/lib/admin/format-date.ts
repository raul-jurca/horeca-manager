/** `12 Jan 2027`, in UTC so the server and the browser print the same text. */
const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
/** `12 Jan 2027, 14:05 UTC`. */
const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function formatAdminDate(iso: string): string {
  return DATE.format(new Date(iso));
}

export function formatAdminDateTime(iso: string): string {
  return `${DATE_TIME.format(new Date(iso))} UTC`;
}
