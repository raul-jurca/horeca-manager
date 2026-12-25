import type { NotificationTemplate, NotifyChannel } from "@repo/shared";
import type { RenderedMessage } from "../templates";

export type OutgoingMessage = {
  channel: NotifyChannel;
  recipient: string;
  template: NotificationTemplate;
  reservationId: string;
  rendered: RenderedMessage;
};

/** `held`: deliberately not sent (no provider, stub). `sent`: the provider accepted it. */
export type AdapterResult =
  { outcome: "sent" } | { outcome: "held"; reason: string } | { outcome: "failed"; error: string };

export type ChannelAdapter = (message: OutgoingMessage) => Promise<AdapterResult>;
