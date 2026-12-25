import type { NotifyChannel } from "@repo/shared";

/**
 * Whether an email provider is configured. There is none until phase 10 (spec 004 Q-D): flip this (or read
 * the provider's env var) when it arrives, and `messageWillBeHeld` and the email adapter follow.
 */
export const EMAIL_PROVIDER_CONFIGURED = false;

/**
 * Whether a message for this tenant and channel will be held rather than sent (spec 004 AC 10, "Unsent
 * message"). Decided before the action responds, so the success screen can say "Message not sent. Call the
 * guest". True for the demo tenant, the phone channel (a logged stub) and email without a provider.
 */
export function messageWillBeHeld(opts: {
  isDemo: boolean;
  channel: NotifyChannel;
  emailProviderConfigured?: boolean;
}): boolean {
  if (opts.isDemo) return true;
  if (opts.channel === "phone") return true;
  return !(opts.emailProviderConfigured ?? EMAIL_PROVIDER_CONFIGURED);
}
