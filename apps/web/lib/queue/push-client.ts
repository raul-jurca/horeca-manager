/**
 * Browser side of Web Push (spec 005 AC 9). The VAPID public key arrives as a prop; nothing here reads env.
 * `pushSupported` is pure over a window-like so it can be tested; `subscribeBrowser` needs a real browser.
 */

type PushEnv = {
  navigator?: { serviceWorker?: unknown };
  PushManager?: unknown;
  Notification?: unknown;
};

/** Service workers, `PushManager` and `Notification` all present (iPhone Safari outside an installed app has none). */
export function pushSupported(env: PushEnv | undefined): boolean {
  return Boolean(
    env && env.navigator && "serviceWorker" in env.navigator && env.PushManager && env.Notification,
  );
}

export function browserPushSupported(): boolean {
  return typeof window !== "undefined" && pushSupported(window);
}

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type PushKeys = { endpoint: string; p256dh: string; auth: string };

/** Ask for permission. Call it from a tap: Safari needs a user gesture. */
export async function askPermission(): Promise<"granted" | "denied" | "default"> {
  try {
    return await Notification.requestPermission();
  } catch {
    return "denied";
  }
}

/**
 * Register `/sw.js` and subscribe with the VAPID key. Permission must already be granted. Returns the three
 * parts `subscribePush` stores, or null when the browser refuses.
 */
export async function subscribeBrowser(publicKey: string): Promise<PushKeys | null> {
  try {
    if (Notification.permission !== "granted") return null;
    await navigator.serviceWorker.register("/sw.js");
    const registration = await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      }));
    const json = subscription.toJSON();
    const { p256dh, auth } = json.keys ?? {};
    if (!json.endpoint || !p256dh || !auth) return null;
    return { endpoint: json.endpoint, p256dh, auth };
  } catch {
    return null;
  }
}
