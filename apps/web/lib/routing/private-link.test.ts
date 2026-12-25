import { describe, expect, it } from "vitest";
import {
  PRIVATE_LINK_HEADERS,
  applyPrivateLinkHeaders,
  isPrivateLinkPath,
  isPrivateLinkRequest,
} from "./private-link";

const TOKEN = "0123456789abcdef0123456789abcdef";

describe("private link headers", () => {
  it("sets no-referrer, noindex and no-store", () => {
    const res = new Response("x");
    applyPrivateLinkHeaders(res);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(Object.keys(PRIVATE_LINK_HEADERS)).toHaveLength(3);
  });
});

describe("isPrivateLinkPath", () => {
  it.each([
    `/book/${TOKEN}`,
    `/book/${TOKEN}/`,
    `/book/${TOKEN}/calendar.ics`,
    `/%62ook/${TOKEN}`,
    `/book/x`,
  ])("%s is a private link", (p) => expect(isPrivateLinkPath(p)).toBe(true));
  it.each(["/", "/book", "/book/", "/menu", "/booking/x", "/pos/book/x"])("%s is not", (p) =>
    expect(isPrivateLinkPath(p)).toBe(false),
  );
});

describe("isPrivateLinkRequest", () => {
  const root = "localhost:3000";
  it("covers the path form and the subdomain form", () => {
    expect(
      isPrivateLinkRequest({ host: root, pathname: `/r/bistro/book/${TOKEN}`, rootDomain: root }),
    ).toBe(true);
    expect(
      isPrivateLinkRequest({
        host: `bistro.${root}`,
        pathname: `/book/${TOKEN}`,
        rootDomain: root,
      }),
    ).toBe(true);
  });
  it("leaves the booking page and other pages alone", () => {
    expect(isPrivateLinkRequest({ host: root, pathname: "/r/bistro/book", rootDomain: root })).toBe(
      false,
    );
    expect(
      isPrivateLinkRequest({ host: `bistro.${root}`, pathname: "/menu", rootDomain: root }),
    ).toBe(false);
    expect(isPrivateLinkRequest({ host: root, pathname: "/book/x", rootDomain: root })).toBe(false);
  });
});
