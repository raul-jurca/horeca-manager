import { pushCopy } from "@/lib/copy/queue";
import { clean } from "./templates";

export const PUSH_TITLE_MAX = 120;
export const PUSH_BODY_MAX = 160;
const TABLE_LABEL_MAX = 20;

export type PushPayload = { title: string; body: string; url: string };

/**
 * The text of a queue push, rendered at send time from the template and its params (the SQL stores no body, as
 * for the reservation messages). Pure. `restaurant` and the table label are untrusted text: control characters
 * are stripped and both are truncated. `url` is the page the notification opens: a same-origin check in the
 * service worker decides whether it is used.
 */
export function renderPushPayload(input: {
  template: "queue_called";
  params: Record<string, unknown>;
  restaurant: string;
  url: string;
}): PushPayload {
  const label =
    typeof input.params.table_label === "string"
      ? clean(input.params.table_label, TABLE_LABEL_MAX)
      : "";
  return {
    title: clean(pushCopy.title(clean(input.restaurant, 60)), PUSH_TITLE_MAX),
    body: clean(pushCopy.body(label === "" ? null : label), PUSH_BODY_MAX),
    url: input.url,
  };
}
