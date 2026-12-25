import { describe, expect, it } from "vitest";
import { pushSupported, urlBase64ToUint8Array } from "./push-client";

describe("pushSupported", () => {
  const full = { navigator: { serviceWorker: {} }, PushManager: class {}, Notification: class {} };
  it("needs service workers, PushManager and Notification", () => {
    expect(pushSupported(full)).toBe(true);
    expect(pushSupported({ ...full, PushManager: undefined })).toBe(false);
    expect(pushSupported({ ...full, Notification: undefined })).toBe(false);
    expect(pushSupported({ ...full, navigator: {} })).toBe(false);
    expect(pushSupported(undefined)).toBe(false);
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes base64url without padding", () => {
    expect([...urlBase64ToUint8Array("AQID")]).toEqual([1, 2, 3]);
    expect([...urlBase64ToUint8Array("-_8")]).toEqual([251, 255]);
  });
});
