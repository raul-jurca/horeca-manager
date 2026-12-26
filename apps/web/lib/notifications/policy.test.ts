import { describe, expect, it } from "vitest";
import { messageWillBeHeld } from "./policy";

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
  it("holds email without a provider, and releases it once there is one", () => {
    expect(messageWillBeHeld({ isDemo: false, channel: "email" })).toBe(true);
    expect(
      messageWillBeHeld({ isDemo: false, channel: "email", emailProviderConfigured: false }),
    ).toBe(true);
    expect(
      messageWillBeHeld({ isDemo: false, channel: "email", emailProviderConfigured: true }),
    ).toBe(false);
  });
});
