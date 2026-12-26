import { readEmailProvider } from "../email-provider";
import { sendThrough } from "./email-transport";
import type { ChannelAdapter } from "./types";

/**
 * Email (spec 007 AC 18, ADR 0022). The provider comes from the environment (`readEmailProvider`): Resend, or
 * Mailpit locally and in CI. With neither, the row is logged and `held`, as before. The demo never gets here
 * (`deliver` holds it first). It logs the template id and the reservation id only, never the address or the body,
 * and returns a short error code, never the provider's text. There is no retry.
 */
export const emailAdapter: ChannelAdapter = async (m) => {
  const provider = readEmailProvider();
  if (!provider) {
    console.info(
      `[notifications] email held, no provider: template=${m.template} reservation=${m.reservationId}`,
    );
    return { outcome: "held", reason: "no_email_provider" };
  }
  const result = await sendThrough(provider, {
    to: m.recipient,
    subject: m.rendered.subject,
    text: m.rendered.text,
    html: m.rendered.html,
  });
  if (result.ok) return { outcome: "sent" };
  console.error(
    `[notifications] email failed (${result.error}): template=${m.template} reservation=${m.reservationId}`,
  );
  return { outcome: "failed", error: result.error };
};
