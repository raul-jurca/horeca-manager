import { describe, expect, it } from "vitest";
import { isNotCrossOrigin, isSameOriginBeacon } from "./same-origin";

const h = (o: Record<string, string>) => new Headers(o);

describe("isSameOriginBeacon", () => {
  it("trusts Sec-Fetch-Site first", () => {
    expect(isSameOriginBeacon(h({ "sec-fetch-site": "same-origin" }))).toBe(true);
    for (const site of ["cross-site", "same-site", "none"]) {
      expect(
        isSameOriginBeacon(h({ "sec-fetch-site": site, origin: "http://a.test", host: "a.test" })),
      ).toBe(false);
    }
  });

  it("else compares Origin with Host", () => {
    expect(
      isSameOriginBeacon(
        h({ origin: "http://bistro.localhost:3113", host: "bistro.localhost:3113" }),
      ),
    ).toBe(true);
    expect(isSameOriginBeacon(h({ origin: "https://evil.test", host: "bistro.test" }))).toBe(false);
    expect(isSameOriginBeacon(h({ origin: "http://bistro.test:81", host: "bistro.test" }))).toBe(
      false,
    );
    expect(isSameOriginBeacon(h({ origin: "not a url", host: "bistro.test" }))).toBe(false);
  });

  it("refuses a request with neither signal", () => {
    expect(isSameOriginBeacon(h({}))).toBe(false);
    expect(isSameOriginBeacon(h({ host: "bistro.test" }))).toBe(false);
    expect(isSameOriginBeacon(h({ origin: "http://bistro.test" }))).toBe(false);
  });
});

describe("isNotCrossOrigin (calls that can only weaken access)", () => {
  it("lets a header-less request through, refuses an explicit other origin", () => {
    expect(isNotCrossOrigin(h({}))).toBe(true);
    expect(isNotCrossOrigin(h({ "sec-fetch-site": "same-origin" }))).toBe(true);
    for (const site of ["cross-site", "same-site", "none"]) {
      expect(isNotCrossOrigin(h({ "sec-fetch-site": site }))).toBe(false);
    }
    expect(isNotCrossOrigin(h({ origin: "http://a.test", host: "a.test" }))).toBe(true);
    expect(isNotCrossOrigin(h({ origin: "https://evil.test", host: "a.test" }))).toBe(false);
    expect(isNotCrossOrigin(h({ origin: "not a url", host: "a.test" }))).toBe(false);
    expect(isNotCrossOrigin(h({ origin: "http://a.test" }))).toBe(false);
  });
});
