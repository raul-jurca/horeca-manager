// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}));

import { MenuTabs } from "./MenuTabs";

afterEach(cleanup);
const hrefs = { products: "/r/bistro/manage/menu", publicPage: "/r/bistro/manage/menu/public" };

describe("MenuTabs", () => {
  it("links to the hrefs it is given (the tenant prefix is kept)", () => {
    render(<MenuTabs current="products" hrefs={hrefs} />);
    expect(screen.getByRole("link", { name: "Products" }).getAttribute("href")).toBe(
      hrefs.products,
    );
    expect(screen.getByRole("link", { name: "Public page" }).getAttribute("href")).toBe(
      hrefs.publicPage,
    );
  });
  it("marks the current tab", () => {
    render(<MenuTabs current="public" hrefs={hrefs} />);
    expect(screen.getByRole("link", { name: "Public page" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.getByRole("link", { name: "Products" }).getAttribute("aria-current")).toBeNull();
  });
});
