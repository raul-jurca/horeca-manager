import "server-only";

/**
 * The VAPID keys of Web Push (spec 005 AC 9, plan U6): `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
 * `VAPID_SUBJECT` (a `mailto:` or https URL), all optional server env vars. Push is off unless every one is set;
 * nothing else depends on them (CI sets none). The private key never leaves `deliver`'s adapter.
 */
export type VapidDetails = { subject: string; publicKey: string; privateKey: string };

export function readVapid(env: NodeJS.ProcessEnv = process.env): VapidDetails | null {
  const subject = env.VAPID_SUBJECT?.trim();
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!subject || !publicKey || !privateKey) return null;
  return { subject, publicKey, privateKey };
}
