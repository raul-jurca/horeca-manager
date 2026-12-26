/**
 * The notice on a guest's private booking and queue links while the restaurant is deactivated (spec 009 amendment 3,
 * AC 11). `phone` comes from the link's own reader (`reservation_lookup` or `queue_live`), never from another call.
 * Without a phone the sentence ends at "directly.".
 */
export const CLOSED_ONLINE_COPY = {
  label: "Notice",
  before: "The restaurant is temporarily closed online. Contact it directly",
  text: (phone: string | null) =>
    `The restaurant is temporarily closed online. Contact it directly${phone ? `: ${phone}` : ""}.`,
} as const;
