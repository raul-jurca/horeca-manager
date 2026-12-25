// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TenantPager } from "./TenantPager";
import { TenantSearch } from "./TenantSearch";

describe("TenantSearch", () => {
  it("is a labelled GET search form to /admin that keeps the query", () => {
    render(<TenantSearch query="bistro" />);
    const form = screen.getByRole("search");
    expect(form.getAttribute("action")).toBe("/admin");
    expect(form.getAttribute("method")).toBe("get");
    const input = screen.getByLabelText("Search by name or slug") as HTMLInputElement;
    expect(input.name).toBe("q");
    expect(input.value).toBe("bistro");
    expect(screen.getByRole("link", { name: "Clear search" }).getAttribute("href")).toBe("/admin");
  });

  it("has no clear link without a query", () => {
    render(<TenantSearch query="" />);
    expect(screen.queryByRole("link", { name: "Clear search" })).toBeNull();
  });
});

describe("TenantPager", () => {
  it("renders nothing for one page", () => {
    const { container } = render(<TenantPager search="" page={1} total={50} />);
    expect(container.innerHTML).toBe("");
  });

  it("links to the next page only on page 1, keeping the search", () => {
    render(<TenantPager search="a b" page={1} total={120} />);
    expect(screen.getByText("Page 1 of 3 (120 restaurants)")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Next page" }).getAttribute("href")).toBe(
      "/admin?q=a+b&page=2",
    );
    expect(screen.queryByRole("link", { name: "Previous page" })).toBeNull();
  });

  it("links both ways in the middle and back to /admin on page 2 -> 1", () => {
    const { rerender } = render(<TenantPager search="" page={2} total={120} />);
    expect(screen.getByRole("link", { name: "Previous page" }).getAttribute("href")).toBe("/admin");
    expect(screen.getByRole("link", { name: "Next page" }).getAttribute("href")).toBe(
      "/admin?page=3",
    );
    rerender(<TenantPager search="" page={3} total={120} />);
    expect(screen.queryByRole("link", { name: "Next page" })).toBeNull();
  });
});
