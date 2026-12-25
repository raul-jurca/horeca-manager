import type { NotifyChannel } from "@repo/shared";
import { emailAdapter } from "./email";
import { phoneAdapter } from "./phone";
import type { ChannelAdapter } from "./types";

export const ADAPTERS: Record<NotifyChannel, ChannelAdapter> = {
  email: emailAdapter,
  phone: phoneAdapter,
};
export type { AdapterResult, ChannelAdapter, OutgoingMessage } from "./types";
