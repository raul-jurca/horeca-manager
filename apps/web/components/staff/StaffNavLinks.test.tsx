// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ pathname: "/r/bistro/manage" }));
vi.mock("next/navigation", () => ({ usePathname: () => m.pathname }));

import { StaffNavLinks } from "./StaffNavLinks";

const items = [
  { href: "/r/bistro/pos", label: "POS" },
  { href: "/r/bistro/manage", label: "Manage" },
  { href: "/r/bistro/manage/qr", label: "QR code" },
];

describe("StaffNavLinks", () => {
  it("marks the area the visible path is in", () => {
    m.pathname = "/r/bistro/manage";
    render(<StaffNavLinks items={items} />);
    expect(screen.getByRole("link", { name: "Manage" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "POS" }).hasAttribute("aria-current")).toBe(false);
  });

  it("matches nested paths", () => {
    m.pathname = "/r/bistro/pos/tables";
    render(<StaffNavLinks items={items} />);
    expect(screen.getByRole("link", { name: "POS" }).getAttribute("aria-current")).toBe("page");
  });

  it("prefers the most specific item over its parent", () => {
    m.pathname = "/r/bistro/manage/qr";
    render(<StaffNavLinks items={items} />);
    expect(screen.getByRole("link", { name: "QR code" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Manage" }).hasAttribute("aria-current")).toBe(false);
  });
});
