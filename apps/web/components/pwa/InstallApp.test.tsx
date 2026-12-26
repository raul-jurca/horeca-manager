// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InstallApp } from "./InstallApp";

const realUserAgent = navigator.userAgent;
const setUserAgent = (value: string) =>
  Object.defineProperty(navigator, "userAgent", { value, configurable: true });
const setStandalone = (on: boolean) =>
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({ matches: on && q === "(display-mode: standalone)" }),
  });

beforeEach(() => setStandalone(false));
afterEach(() => {
  setUserAgent(realUserAgent);
  Reflect.deleteProperty(window, "matchMedia");
});

function fireInstallPrompt() {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt });
  act(() => void window.dispatchEvent(event));
  return { prompt, event };
}

describe("InstallApp (spec 007 AC 28)", () => {
  it("shows nothing until the browser offers an install", () => {
    render(<InstallApp />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers 'Install app' when the browser fires beforeinstallprompt, and prompts on tap", async () => {
    render(<InstallApp />);
    const { prompt, event } = fireInstallPrompt();
    expect(event.defaultPrevented).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Install app" }));
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("offers 'Add to Home Screen' with the Share hint on iPad Safari", async () => {
    setUserAgent("Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4");
    render(<InstallApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Add to Home Screen" }));
    expect(screen.getByRole("dialog").textContent).toContain("Tap Share, then Add to Home Screen");
  });

  it("shows nothing once the app runs standalone", () => {
    setStandalone(true);
    setUserAgent("Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4");
    render(<InstallApp />);
    fireInstallPrompt();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("hides the button after the app is installed", async () => {
    render(<InstallApp />);
    fireInstallPrompt();
    await screen.findByRole("button", { name: "Install app" });
    act(() => void window.dispatchEvent(new Event("appinstalled")));
    expect(screen.queryByRole("button")).toBeNull();
  });
});
