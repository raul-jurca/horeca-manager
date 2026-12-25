// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_MONEY_FORMAT, type MenuItem } from "@repo/shared";
import { MenuItemRow } from "./MenuItemRow";

const item: MenuItem = {
  id: "e0000000-0000-0000-0001-000000000001",
  tenant_id: "a0000000-0000-0000-0000-000000000001",
  category_id: "c0000000-0000-0000-0001-000000000001",
  name: "Ciorbă de burtă",
  description: "Cu smântână",
  price_minor: 2800,
  currency: "RON",
  available: true,
  sort_order: 1,
  allergens: ["milk"],
  dietary: ["spicy"],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
} as MenuItem;

describe("MenuItemRow", () => {
  it("links to the item and shows name, price, description and labels", () => {
    render(
      <ul>
        <MenuItemRow format={DEFAULT_MONEY_FORMAT} item={item} href="menu/e1" />
      </ul>,
    );
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("menu/e1");
    expect(link.textContent).toContain("Ciorbă de burtă");
    expect(link.textContent?.replace(/\s/g, " ")).toContain("28,00 lei");
    expect(link.textContent).toContain("Cu smântână");
    expect(link.textContent).toContain("Contains: Milk");
    expect(link.textContent).toContain("Spicy");
    expect(screen.queryByText("Sold out")).toBeNull();
  });

  it("shows the house recommendation as text, only for a featured item", () => {
    const { rerender } = render(
      <ul>
        <MenuItemRow format={DEFAULT_MONEY_FORMAT} item={item} href="menu/e1" />
      </ul>,
    );
    expect(screen.queryByText("House recommendation")).toBeNull();
    rerender(
      <ul>
        <MenuItemRow
          format={DEFAULT_MONEY_FORMAT}
          item={{ ...item, featured: true }}
          href="menu/e1"
        />
      </ul>,
    );
    expect(screen.getByText("House recommendation")).toBeTruthy();
  });

  it("labels an unavailable item as sold out", () => {
    render(
      <ul>
        <MenuItemRow
          format={DEFAULT_MONEY_FORMAT}
          item={{ ...item, available: false }}
          href="menu/e1"
        />
      </ul>,
    );
    expect(screen.getByText("Sold out")).toBeTruthy();
    expect(screen.getByRole("link")).toBeTruthy(); // still opens the item page
  });
});
