import { describe, expect, it } from "vitest";
import { ipadCanInstall, iphoneNeedsInstall, isStandalone, type InstallEnv } from "./install";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPAD_MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36";

const env = (
  userAgent: string,
  extra: Partial<InstallEnv["navigator"]> = {},
  standalone = false,
): InstallEnv => ({
  navigator: { userAgent, ...extra },
  matchMedia: (q) => ({ matches: standalone && q === "(display-mode: standalone)" }),
});

describe("install detection", () => {
  it("asks an iPhone in the browser to add the page to the Home Screen", () => {
    expect(iphoneNeedsInstall(env(IPHONE))).toBe(true);
  });
  it("shows nothing once the iPhone runs standalone, by media query or navigator.standalone", () => {
    expect(iphoneNeedsInstall(env(IPHONE, {}, true))).toBe(false);
    expect(iphoneNeedsInstall(env(IPHONE, { standalone: true }))).toBe(false);
  });
  it("leaves other browsers alone", () => {
    expect(iphoneNeedsInstall(env(CHROME))).toBe(false);
    expect(iphoneNeedsInstall(env(IPAD_MAC_UA, { platform: "MacIntel", maxTouchPoints: 5 }))).toBe(
      false,
    );
    expect(iphoneNeedsInstall(undefined)).toBe(false);
  });
  it("finds an iPad, also when it presents as a Mac", () => {
    expect(ipadCanInstall(env("Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X)"))).toBe(true);
    expect(ipadCanInstall(env(IPAD_MAC_UA, { platform: "MacIntel", maxTouchPoints: 5 }))).toBe(
      true,
    );
    expect(ipadCanInstall(env(IPAD_MAC_UA, { platform: "MacIntel", maxTouchPoints: 0 }))).toBe(
      false,
    );
    expect(
      ipadCanInstall(env(IPAD_MAC_UA, { platform: "MacIntel", maxTouchPoints: 5 }, true)),
    ).toBe(false);
  });
  it("treats a failing matchMedia as not standalone", () => {
    const broken: InstallEnv = {
      navigator: { userAgent: CHROME },
      matchMedia: () => {
        throw new Error("no");
      },
    };
    expect(isStandalone(broken)).toBe(false);
  });
});
