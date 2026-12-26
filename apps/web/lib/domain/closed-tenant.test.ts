import { describe, expect, it } from "vitest";
import { closedTenantPath } from "./closed-tenant";

const TOKEN = "0123456789abcdef0123456789abcdef";

describe("closedTenantPath", () => {
  it("keeps the guest's private booking and queue links", () => {
    for (const p of [
      `/book/${TOKEN}`,
      `/book/${TOKEN}/`,
      `/book/${TOKEN}/calendar.ics`,
      `/queue/${TOKEN}`,
      `/queue/${TOKEN}/`,
      `/queue/${TOKEN}/manifest.webmanifest`,
    ]) {
      expect(closedTenantPath(p), p).toBe("guest_link");
    }
  });

  it("keeps the sign-in pages reachable", () => {
    for (const p of ["/login", "/login/", "/forgot-password"]) {
      expect(closedTenantPath(p), p).toBe("sign_in");
    }
  });

  it("closes the staff inbox of a deactivated restaurant with everything else (spec 008)", () => {
    for (const p of ["/pos/requests", "/pos/requests/", "/pos", "/pos/requests?table=x"]) {
      expect(closedTenantPath(p), p).toBe("closed");
    }
  });

  it("lets the staff manifest reach its route handler, which answers 404 (spec 007 AC 26)", () => {
    expect(closedTenantPath("/manifest.webmanifest")).toBe("manifest");
    expect(closedTenantPath("/manifest.webmanifest/x")).toBe("closed");
    expect(closedTenantPath("/%6danifest.webmanifest")).toBe("closed");
  });

  it("closes the public pages of the spec: home, menu, menu item, booking, queue and its screen", () => {
    for (const p of [
      "/",
      "/menu",
      `/menu/${"1".repeat(8)}-1111-4111-8111-${"1".repeat(12)}`,
      "/book",
      "/queue",
      "/queue/screen",
      "/queue/screen/",
    ]) {
      expect(closedTenantPath(p), p).toBe("closed");
    }
  });

  it("closes anything that is not exactly a guest link, including encoded or traversal tricks", () => {
    for (const p of [
      "/queue/%73creen",
      `/book/%2e%2e/${TOKEN}`,
      `/book/${TOKEN}/other`,
      `/book/${TOKEN}/calendar.ics/x`,
      `/queue/${TOKEN}/x`,
      `/queue/${TOKEN.toUpperCase()}`,
      "/book/short",
      "/queue/screen/extra",
      `/BOOK/${TOKEN}`,
      `//book/${TOKEN}`,
      "/login/extra",
      "/loginx",
      "/robots.txt",
    ]) {
      expect(closedTenantPath(p), p).toBe("closed");
    }
  });
});
