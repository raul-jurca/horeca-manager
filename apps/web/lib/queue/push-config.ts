import "server-only";
import { readVapid } from "@/lib/notifications/vapid";

export type PushConfig = { enabled: false; publicKey: null } | { enabled: true; publicKey: string };

/**
 * Whether "Notify me" can be offered, and the VAPID public key the browser subscribes with. Called from a Server
 * Component, which passes the key down as a prop (no `NEXT_PUBLIC_` variable, spec AC 9). `enabled` is false when
 * any of the three VAPID vars is missing; the private key is never returned.
 */
export function getPushConfig(env: NodeJS.ProcessEnv = process.env): PushConfig {
  const vapid = readVapid(env);
  return vapid
    ? { enabled: true, publicKey: vapid.publicKey }
    : { enabled: false, publicKey: null };
}
