import type { NotificationTemplate } from "@repo/shared";
import { messageCopy } from "@/lib/copy/reservations";

/**
 * Renders a guest message from its template, params and the reservation row (the SQL stores no body, spec
 * 004 AC 13). Pure. The guest's name and note are untrusted: control characters are stripped, they are
 * truncated, and HTML-escaped in the HTML body.
 */

export const NAME_MAX_IN_MESSAGE = 40;
export const NOTE_MAX_IN_MESSAGE = 120;
export const REASON_MAX_IN_MESSAGE = 200;

export type MessageReservation = {
  starts_at: string;
  party: number;
  name: string;
  note: string | null;
};
export type MessageTenant = { name: string; phone: string | null; timezone: string };
export type RenderInput = {
  template: NotificationTemplate;
  params: Record<string, unknown>;
  reservation: MessageReservation;
  tenant: MessageTenant;
  /** The private link: only in messages created by a guest booking (the raw token exists only then). */
  link: string | null;
  /** The platform's `/privacy` page, absolute (spec 007 AC 20): every message ends with it. */
  privacyUrl: string;
};
export type RenderedMessage = { subject: string; text: string; html: string };

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip control characters and collapse whitespace, then truncate with an ellipsis. */
export function clean(value: string, max: number): string {
  const flat = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...flat];
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`
    : flat;
}

export function formatWhen(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

export function renderMessage(input: RenderInput): RenderedMessage {
  const { template, params, reservation, tenant, link, privacyUrl } = input;
  const restaurant = clean(tenant.name, 80);
  const name = clean(reservation.name, NAME_MAX_IN_MESSAGE);
  const note = reservation.note ? clean(reservation.note, NOTE_MAX_IN_MESSAGE) : null;
  const when = formatWhen(reservation.starts_at, tenant.timezone);

  // lines: [text, isDetail]; the HTML body escapes each one
  const lines: string[] = [messageCopy.intro[template]];
  if (template === "reservation_changed") {
    if (params.change === "time") {
      const prev = str(params.previous_starts_at);
      lines.push(prev ? messageCopy.changedTime(formatWhen(prev, tenant.timezone)) : "");
    } else {
      lines.push(messageCopy.changedTable);
    }
  }
  const reason = str(params.reason);
  if (reason && (template === "reservation_declined" || template === "reservation_cancelled")) {
    lines.push(messageCopy.reasonLine(clean(reason, REASON_MAX_IN_MESSAGE)));
  }
  const details = [
    restaurant,
    when,
    `${reservation.party} ${reservation.party === 1 ? "guest" : "guests"}`,
    `Name: ${name}`,
    ...(note ? [`Note: ${note}`] : []),
  ];
  const tail: string[] = [];
  if (tenant.phone) tail.push(messageCopy.callUs(clean(tenant.phone, 30)));

  const textParts = [lines.filter(Boolean).join("\n"), details.join("\n")];
  if (link) textParts.push(`${messageCopy.linkLine}\n${link}`);
  if (tail.length) textParts.push(tail.join("\n"));
  textParts.push(`${messageCopy.privacyLine}\n${messageCopy.privacyLabel} ${privacyUrl}`);
  const text = textParts.join("\n\n");

  const p = (s: string) => `<p>${escapeHtml(s)}</p>`;
  const html = [
    "<!doctype html><html><body>",
    ...lines.filter(Boolean).map(p),
    `<p>${details.map(escapeHtml).join("<br>")}</p>`,
    ...(link
      ? [
          `<p>${escapeHtml(messageCopy.linkLine)}<br><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
        ]
      : []),
    ...tail.map(p),
    `<p>${escapeHtml(messageCopy.privacyLine)}<br>${escapeHtml(messageCopy.privacyLabel)} <a href="${escapeHtml(privacyUrl)}">${escapeHtml(privacyUrl)}</a></p>`,
    "</body></html>",
  ].join("");

  return { subject: clean(messageCopy.subject[template](restaurant), 120), text, html };
}
