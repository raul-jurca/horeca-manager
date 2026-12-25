// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MONEY_FORMAT } from "@repo/shared";
import { MenuHighlights, type HighlightDish } from "./MenuHighlights";

afterEach(cleanup);

const dish = (n: number, over: Partial<HighlightDish> = {}): HighlightDish => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  name: `Dish ${n}`,
  description: null,
  price_minor: 1000 * n + 50,
  currency: "RON",
  allergens: [],
  dietary: [],
  ...over,
});

const show = (props: Partial<Parameters<typeof MenuHighlights>[0]> = {}) =>
  render(
    <MenuHighlights
      shown
      title={null}
      dishes={[dish(1), dish(2)]}
      format={DEFAULT_MONEY_FORMAT}
      {...props}
    />,
  );

describe("MenuHighlights", () => {
  it("shows the default title when none is set or it is blank", () => {
    show();
    expect(screen.getByRole("heading", { name: "From the menu" })).toBeTruthy();
    cleanup();
    show({ title: "   " });
    expect(screen.getByRole("heading", { name: "From the menu" })).toBeTruthy();
  });

  it("shows the title and the dishes in order with prices in the tenant format", () => {
    show({ title: "Our recommendations", dishes: [dish(2), dish(1)] });
    expect(screen.getByRole("heading", { name: "Our recommendations" })).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => within(li).getByText(/^Dish/).textContent)).toEqual([
      "Dish 2",
      "Dish 1",
    ]);
    expect(items[0]!.textContent).toContain("20,50\u00a0lei");
  });

  it("renders nothing when hidden", () => {
    const { container } = show({ shown: false });
    expect(container.innerHTML).toBe("");
  });

  it("renders nothing without a dish", () => {
    const { container } = show({ dishes: [] });
    expect(container.innerHTML).toBe("");
  });
});
