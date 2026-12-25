import { describe, expect, it } from "vitest";
import { isRealNavigation } from "./real-navigation";

const req = (headers: Record<string, string> = {}) => ({ headers: new Headers(headers) });

describe("isRealNavigation", () => {
  it("is true for a plain navigation and for an RSC client navigation", () => {
    expect(isRealNavigation(req())).toBe(true);
    expect(isRealNavigation(req({ rsc: "1" }))).toBe(true);
    expect(isRealNavigation(req({ "next-url": "/pos" }))).toBe(true);
  });

  it.each([
    ["Next-Router-Prefetch", "1"],
    ["Next-Router-Segment-Prefetch", "/_tree"],
    ["Purpose", "prefetch"],
    ["Sec-Purpose", "prefetch"],
    ["Sec-Purpose", "prefetch;prerender"],
    ["Purpose", "Prefetch"],
  ])("is false when %s: %s is set", (name, value) => {
    expect(isRealNavigation(req({ [name]: value }))).toBe(false);
  });

  it("is false for the header alone, whatever its value", () => {
    expect(isRealNavigation(req({ "next-router-prefetch": "0" }))).toBe(false);
    expect(isRealNavigation(req({ "next-router-segment-prefetch": "" }))).toBe(false);
  });

  it("ignores unrelated purposes", () => {
    expect(isRealNavigation(req({ purpose: "navigate" }))).toBe(true);
  });
});
