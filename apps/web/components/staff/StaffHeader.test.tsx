// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/r/[tenant]/login/actions", () => ({ signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/r/bistro/pos" }));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path}`,
}));

import { StaffHeader } from "./StaffHeader";

async function setup(role: "waiter" | "manager" | "host") {
  const el = (await StaffHeader({
    tenantName: "Bistro",
    tenantSlug: "bistro",
    displayName: "Andrei Popa",
    role,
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
    expect(href("Kitchen")).toBe("/r/bistro/pos/kitchen");
    expect(href("Bar")).toBe("/r/bistro/pos/bar");
    expect(screen.queryByRole("link", { name: "Manage" })).toBeNull();
  });

  it("adds the Manage links for a manager", async () => {
    await setup("manager");
    expect(screen.getByRole("link", { name: "Manage" })).toBeTruthy();
  });
});
