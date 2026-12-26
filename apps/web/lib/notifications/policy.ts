import type { NotifyChannel } from "@repo/shared";

/**
 * Whether a message for this tenant and channel will be held rather than sent (spec 004 AC 10, "Unsent
 * message"). Decided before the action responds, so the success screen can say "Message not sent. Call the
 * guest". True for the demo tenant, the phone channel (a logged stub) and email without a provider.
 *
 * `emailProviderConfigured` comes from the caller (`emailProviderConfigured()` of `email-provider.ts`, which reads
 * the environment), so this file stays pure. Absent, no provider is assumed.
 */
export function messageWillBeHeld(opts: {
  isDemo: boolean;
  channel: NotifyChannel;
  emailProviderConfigured?: boolean;
}): boolean {
  if (opts.isDemo) return true;
  if (opts.channel === "phone") return true;
  return !(opts.emailProviderConfigured ?? false);
}
