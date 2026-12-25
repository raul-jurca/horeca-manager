import { describe, expect, it } from "vitest";
import { EMAIL_PROVIDER_CONFIGURED, messageWillBeHeld } from "./policy";

describe("messageWillBeHeld", () => {
  it("holds for the demo tenant on any channel, even with a provider", () => {
    expect(
      messageWillBeHeld({ isDemo: true, channel: "email", emailProviderConfigured: true }),
    ).toBe(true);
    expect(messageWillBeHeld({ isDemo: true, channel: "phone" })).toBe(true);
  });
  it("holds the phone channel (a logged stub)", () => {
    expect(
      messageWillBeHeld({ isDemo: false, channel: "phone", emailProviderConfigured: true }),
    ).toBe(true);
  });
  it("holds email while there is no provider, and releases it once there is one", () => {
    expect(messageWillBeHeld({ isDemo: false, channel: "email" })).toBe(!EMAIL_PROVIDER_CONFIGURED);
    expect(
      messageWillBeHeld({ isDemo: false, channel: "email", emailProviderConfigured: false }),
    ).toBe(true);
    expect(
      messageWillBeHeld({ isDemo: false, channel: "email", emailProviderConfigured: true }),
    ).toBe(false);
  });
  it("is always true today", () => {
    expect(EMAIL_PROVIDER_CONFIGURED).toBe(false);
  });
});
