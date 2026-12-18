// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StaffNav, TopBar } from "./TopBar";

const items = [
  { href: "/pos", label: "Tables" },
  { href: "/pos/orders", label: "Orders" },
];

describe("StaffNav", () => {
  it("is a labelled nav and marks only the current item", () => {
    render(<StaffNav items={items} current="/pos" label="Main" />);
    expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tables" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Orders" }).hasAttribute("aria-current")).toBe(false);
  });
});

describe("TopBar", () => {
  it("renders a banner with title, nav and actions", () => {
    render(<TopBar title="Bistro" nav={<span>nav</span>} actions={<button>Out</button>} />);
    expect(screen.getByRole("banner")).toBeTruthy();
    expect(screen.getByText("Bistro")).toBeTruthy();
    expect(screen.getByText("nav")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Out" })).toBeTruthy();
  });
});
