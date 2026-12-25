// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readLocalTheme, subscribeLocalTheme, writeLocalTheme } from "./theme-local";

beforeEach(() => window.localStorage.clear());

describe("theme-local", () => {
  it("round-trips a theme and ignores anything else", () => {
    expect(readLocalTheme()).toBeNull();
    writeLocalTheme("dark");
    expect(readLocalTheme()).toBe("dark");
    window.localStorage.setItem("hm-demo-theme", "neon");
    expect(readLocalTheme()).toBeNull();
  });
  it("notifies subscribers on a write and stops after unsubscribe", () => {
    const fn = vi.fn();
    const off = subscribeLocalTheme(fn);
    writeLocalTheme("light");
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    writeLocalTheme("dark");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
