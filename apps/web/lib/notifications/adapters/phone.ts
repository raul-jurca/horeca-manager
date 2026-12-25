import type { ChannelAdapter } from "./types";

/**
 * Phone: a logged stub (spec 004 Q-A; real SMS/WhatsApp is out of scope). Logs the template id and the
 * reservation id only, never the number or the text. The row stays `held`.
 */
export const phoneAdapter: ChannelAdapter = async (m) => {
  console.info(`[notifications] phone stub: template=${m.template} reservation=${m.reservationId}`);
  return { outcome: "held", reason: "phone_stub" };
};
