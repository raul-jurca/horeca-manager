import { EMAIL_PROVIDER_CONFIGURED } from "../policy";
import type { ChannelAdapter } from "./types";

/**
 * Email: no provider yet (phase 10, Q-D), so it logs and holds the row. When a provider arrives, send here
 * and return `sent` or `failed`, and flip `EMAIL_PROVIDER_CONFIGURED`.
 */
export const emailAdapter: ChannelAdapter = async (m) => {
  if (!EMAIL_PROVIDER_CONFIGURED) {
    console.info(
      `[notifications] email held, no provider: template=${m.template} reservation=${m.reservationId}`,
    );
    return { outcome: "held", reason: "no_email_provider" };
  }
  return { outcome: "failed", error: "email provider is flagged on but not implemented" };
};
