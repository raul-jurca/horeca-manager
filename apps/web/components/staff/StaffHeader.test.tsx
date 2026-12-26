// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import type { Feature } from "@repo/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/r/[tenant]/pos/requests/actions", () => ({ getRequestsSummaryAction: vi.fn() }));
vi.mock("@/app/r/[tenant]/login/actions", () => ({ signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/r/bistro/pos" }));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path}`,
}));

import { StaffHeader } from "./StaffHeader";

const FULL = ["public_page", "menu_admin", "pos", "kds", "tables_admin"] as const;

async function setup(
  role: "waiter" | "manager" | "host",
  features: readonly Feature[] = FULL,
  inManage = false,
) {
  const el = (await StaffHeader({
    tenantName: "Bistro",
    tenantSlug: "bistro",
    displayName: "Andrei Popa",
    role,
    features,
    inManage,
  })) as ReactElement;
  render(el);
}

describe("StaffHeader", () => {
  it("shows the display name and the role, not an email", async () => {
    await setup("waiter");
    expect(screen.getByText("Andrei Popa")).toBeTruthy();
    expect(screen.getByText("waiter")).toBeTruthy();
  });

  it("links to the table map, Kitchen and Bar", async () => {
    await setup("waiter");
    const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
    expect(href("POS")).toBe("/r/bistro/pos");
    expect(href("Orders")).toBe("/r/bistro/pos/orders");
    expect(href("Kitchen")).toBe("/r/bistro/pos/kitchen");
    expect(href("Bar")).toBe("/r/bistro/pos/bar");
    expect(screen.queryByRole("link", { name: "Manage" })).toBeNull();
  });

  it("adds the Manage links for a manager", async () => {
    await setup("manager");
    expect(screen.getByRole("link", { name: "Manage" })).toBeTruthy();
  });

  // The user chip (a link to My account) is not a navigation item.
  const navLinks = () =>
    screen.queryAllByRole("link").filter((l) => !l.getAttribute("href")?.endsWith("/account"));
  const names = () => navLinks().map((l) => l.textContent);

  it("the user chip links to My account on the page's own form of the URL", async () => {
    await setup("waiter");
    const chip = screen.getByRole("link", { name: "My account (Andrei Popa)" });
    expect(chip.getAttribute("href")).toBe("/r/bistro/account");
    expect(chip.className).toContain("min-h-11");
    expect(chip.textContent).toContain("waiter");
    expect(chip.textContent).toContain("Andrei Popa");
  });

  it("menu plan: manager sees Manage and QR but no POS or stations", async () => {
    await setup("manager", ["public_page", "menu_admin"]);
    expect(names()).toEqual(["Manage", "QR code"]);
  });

  it("on a /manage page the QR link is left to the Admin navigation", async () => {
    await setup("manager", ["public_page", "menu_admin"], true);
    expect(names()).toEqual(["Manage"]);
  });

  it("service or full plan: manager sees everything", async () => {
    await setup("manager", [...FULL, "reservations", "queue"]);
    expect(names()).toEqual([
      "POS",
      "Orders",
      "Kitchen",
      "Bar",
      "Reservations",
      "Queue",
      "Manage",
      "QR code",
    ]);
  });

  it("shows Queue to every staff role, only with the queue feature", async () => {
    await setup("host", [...FULL, "queue"]);
    expect(screen.getByRole("link", { name: "Queue" }).getAttribute("href")).toBe(
      "/r/bistro/pos/queue",
    );
  });

  it("shows To resolve to waiter and manager with guest_requests, after Queue (spec 008 AC 17)", async () => {
    await setup("manager", [...FULL, "queue", "guest_requests"]);
    expect(names().slice(4, 6)).toEqual(["Queue", "To resolve"]);
    expect(screen.getByRole("link", { name: "To resolve" }).getAttribute("href")).toBe(
      "/r/bistro/pos/requests",
    );
  });

  it("shows To resolve to a waiter", async () => {
    await setup("waiter", [...FULL, "guest_requests"]);
    expect(screen.getByRole("link", { name: "To resolve" })).toBeTruthy();
  });

  it("never shows To resolve to a host, and not without the guest_requests feature", async () => {
    await setup("host", [...FULL, "guest_requests"]);
    expect(screen.queryByRole("link", { name: "To resolve" })).toBeNull();
    cleanup();
    await setup("waiter", FULL);
    expect(screen.queryByRole("link", { name: "To resolve" })).toBeNull();
  });

  it("hides Queue on a plan without the queue feature", async () => {
    await setup("waiter", FULL);
    expect(screen.queryByRole("link", { name: "Queue" })).toBeNull();
  });

  it("shows Reservations only with the reservations feature", async () => {
    await setup("waiter", FULL);
    expect(screen.queryByRole("link", { name: "Reservations" })).toBeNull();
  });

  it("links to the reservations screen for a host", async () => {
    await setup("host", [...FULL, "reservations"]);
    expect(screen.getByRole("link", { name: "Reservations" }).getAttribute("href")).toBe(
      "/r/bistro/pos/reservations",
    );
  });

  it("kds-only: stations only", async () => {
    await setup("waiter", ["public_page", "kds"]);
    expect(names()).toEqual(["Kitchen", "Bar"]);
  });

  it("hides Orders without the pos feature", async () => {
    await setup("waiter", ["public_page", "kds"]);
    expect(screen.queryByRole("link", { name: "Orders" })).toBeNull();
  });

  it("menu plan: a waiter sees no staff links", async () => {
    await setup("waiter", ["public_page", "menu_admin"]);
    expect(navLinks()).toHaveLength(0);
  });

  it("never prefetches a link across the /manage boundary, in either direction (decision U16)", async () => {
    const itemsOf = async (inManage: boolean) => {
      const el = (await StaffHeader({
        tenantName: "Bistro",
        tenantSlug: "bistro",
        displayName: "Ana",
        role: "manager",
        features: FULL,
        inManage,
      })) as ReactElement<{ nav: ReactElement<{ items: { href: string; prefetch?: boolean }[] }> }>;
      return el.props.nav.props.items;
    };
    const outside = await itemsOf(false);
    const manageLinks = outside.filter((i) => i.href.includes("/manage"));
    expect(manageLinks.length).toBeGreaterThan(0);
    for (const i of manageLinks) expect(i.prefetch).toBe(false);
    for (const i of outside.filter((i) => !i.href.includes("/manage")))
      expect(i.prefetch).toBeUndefined();
    const inside = await itemsOf(true);
    for (const i of inside.filter((i) => !i.href.includes("/manage")))
      expect(i.prefetch).toBe(false);
    for (const i of inside.filter((i) => i.href.includes("/manage")))
      expect(i.prefetch).toBeUndefined();
  });
});
