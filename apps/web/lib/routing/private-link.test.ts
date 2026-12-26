import { describe, expect, it } from "vitest";
import {
  NOINDEX_HEADERS,
  PRIVATE_LINK_HEADERS,
  applyNoindexHeaders,
  applyPrivateLinkHeaders,
  isPrivateLinkPath,
  isPrivateLinkRequest,
  isQueueScreenPath,
  isQueueScreenRequest,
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

describe("the queue's live link /queue/<token> (spec 005 AC 4)", () => {
  it.each([
    `/queue/${TOKEN}`,
    `/queue/${TOKEN}/`,
    `/%71ueue/${TOKEN}`,
    `/queue/${TOKEN}/anything`,
    `/queue.rsc/${TOKEN}`,
    "/queue/x",
    "/queue/screen/extra", // fails closed
    "/queue/screens",
  ])("%s is a private link", (p) => expect(isPrivateLinkPath(p)).toBe(true));

  it.each([
    "/queue",
    "/queue/",
    "/queue/screen",
    "/queue/screen/",
    "/%71ueue/%73creen",
    "/queue/screen.rsc",
    "/queuing/x",
    "/pos/queue/x",
    "/pos/queue",
  ])("%s is not", (p) => expect(isPrivateLinkPath(p)).toBe(false));

  it("covers the path form and the subdomain form of a request", () => {
    const root = "localhost:3000";
    expect(
      isPrivateLinkRequest({ host: root, pathname: `/r/bistro/queue/${TOKEN}`, rootDomain: root }),
    ).toBe(true);
    expect(
      isPrivateLinkRequest({
        host: `bistro.${root}`,
        pathname: `/queue/${TOKEN}`,
        rootDomain: root,
      }),
    ).toBe(true);
    expect(
      isPrivateLinkRequest({ host: root, pathname: "/r/bistro/queue", rootDomain: root }),
    ).toBe(false);
    expect(
      isPrivateLinkRequest({ host: root, pathname: "/r/bistro/queue/screen", rootDomain: root }),
    ).toBe(false);
  });
});

describe("the table page /t/<code> (spec 008)", () => {
  const CODE = "AbCdEfGhIjKlMnOpQrStUv";
  it.each([`/t/${CODE}`, `/t/${CODE}/`, `/%74/${CODE}`, `/t.rsc/${CODE}`, "/t/x"])(
    "%s is a private link",
    (p) => expect(isPrivateLinkPath(p)).toBe(true),
  );
  it.each(["/t", "/t/", "/tables/x", "/menu/t", "/pos/t/x"])("%s is not", (p) =>
    expect(isPrivateLinkPath(p)).toBe(false),
  );
  it("covers the path form and the subdomain form of a request", () => {
    const root = "localhost:3000";
    expect(
      isPrivateLinkRequest({ host: root, pathname: `/r/bistro/t/${CODE}`, rootDomain: root }),
    ).toBe(true);
    expect(
      isPrivateLinkRequest({ host: `bistro.${root}`, pathname: `/t/${CODE}`, rootDomain: root }),
    ).toBe(true);
  });
});

describe("the entrance screen /queue/screen", () => {
  it("is noindex only, not a private link", () => {
    const res = new Response("x");
    applyNoindexHeaders(res);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("cache-control")).toBeNull();
    expect(res.headers.get("referrer-policy")).toBeNull();
    expect(Object.keys(NOINDEX_HEADERS)).toEqual(["x-robots-tag"]);
  });
  it.each(["/queue/screen", "/queue/screen/", "/%71ueue/%73creen", "/queue/screen.rsc"])(
    "%s is the screen",
    (p) => expect(isQueueScreenPath(p)).toBe(true),
  );
  it.each(["/queue", `/queue/${TOKEN}`, "/queue/screen/x", "/screen", "/pos/queue/screen"])(
    "%s is not",
    (p) => expect(isQueueScreenPath(p)).toBe(false),
  );
  it("is recognised on both host forms", () => {
    const root = "localhost:3000";
    expect(
      isQueueScreenRequest({ host: root, pathname: "/r/bistro/queue/screen", rootDomain: root }),
    ).toBe(true);
    expect(
      isQueueScreenRequest({ host: `bistro.${root}`, pathname: "/queue/screen", rootDomain: root }),
    ).toBe(true);
    expect(
      isQueueScreenRequest({ host: root, pathname: `/r/bistro/queue/${TOKEN}`, rootDomain: root }),
    ).toBe(false);
  });
});
