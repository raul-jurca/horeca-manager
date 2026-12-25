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

import { isTopLevelNavigation } from "./real-navigation";

describe("isTopLevelNavigation", () => {
  const doc = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
  it("is true only for navigate + document", () => {
    expect(isTopLevelNavigation(req(doc))).toBe(true);
    expect(isTopLevelNavigation(req({}))).toBe(false);
    expect(isTopLevelNavigation(req({ "sec-fetch-mode": "navigate" }))).toBe(false);
    expect(isTopLevelNavigation(req({ "sec-fetch-dest": "document" }))).toBe(false);
    expect(isTopLevelNavigation(req({ "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }))).toBe(
      false,
    );
    expect(isTopLevelNavigation(req({ ...doc, "sec-fetch-dest": "iframe" }))).toBe(false);
  });

  it("is false when any prefetch marker is present", () => {
    const markers: Record<string, string>[] = [
      { "next-router-prefetch": "1" },
      { "next-router-segment-prefetch": "/x" },
      { purpose: "prefetch" },
      { "sec-purpose": "prefetch;prerender" },
    ];
    for (const h of markers) {
      expect(isTopLevelNavigation(req({ ...doc, ...h }))).toBe(false);
    }
  });
});
