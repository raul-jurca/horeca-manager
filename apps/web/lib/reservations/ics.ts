/** A calendar file (RFC 5545) for one booking (spec 004 AC 6, plan R9). Pure, no dependency. */

export type IcsInput = {
  /** Stable id of the event: derived from the token hash by the caller, never the raw token. */
  uid: string;
  startsAt: string;
  endsAt: string;
  restaurantName: string;
  restaurantPhone: string | null;
  party: number;
  /** Booked time of creation; defaults to now. */
  stamp?: Date;
};

function utc(iso: string): string {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** Escape a TEXT value: backslash, semicolon, comma and newlines; strip control characters. */
export function icsText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

const ENCODER = new TextEncoder();

/** Fold a content line at 75 octets with CRLF + space. */
function fold(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = ENCODER.encode(ch).length;
    if (bytes + size > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

export function buildIcs(input: IcsInput): string {
  const description = [
    `Table for ${input.party}`,
    ...(input.restaurantPhone ? [`Call ${input.restaurantPhone}`] : []),
  ].join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Restaurant Platform//Reservations//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${input.uid.replace(/[^A-Za-z0-9-]/g, "")}@reservations`,
    `DTSTAMP:${utc((input.stamp ?? new Date()).toISOString())}`,
    `DTSTART:${utc(input.startsAt)}`,
    `DTEND:${utc(input.endsAt)}`,
    `SUMMARY:${icsText(`Table at ${input.restaurantName}`)}`,
    `DESCRIPTION:${icsText(description)}`,
    `LOCATION:${icsText(input.restaurantName)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
