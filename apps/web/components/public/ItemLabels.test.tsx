// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ItemLabels } from "./ItemLabels";

describe("ItemLabels", () => {
  it("renders nothing when there are no allergens and no dietary labels", () => {
    const { container } = render(<ItemLabels allergens={[]} dietary={[]} />);
    expect(container.innerHTML).toBe("");
    expect(screen.queryByText(/none/i)).toBeNull();
  });

  it("lists allergen and dietary names as text, in the shared order", () => {
    render(<ItemLabels allergens={["milk", "gluten"]} dietary={["spicy", "vegan"]} />);
    expect(screen.getByText("Contains:").parentElement?.textContent).toBe("Contains: Gluten, Milk");
    expect(screen.getByText("Vegan · Spicy")).toBeTruthy();
  });

  it("list layout gives each allergen its own item under a heading", () => {
    render(<ItemLabels allergens={["nuts", "eggs"]} dietary={[]} layout="list" />);
    expect(screen.getByRole("heading", { name: "Contains allergens" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Eggs",
      "Tree nuts",
    ]);
    expect(screen.queryByRole("heading", { name: "Dietary" })).toBeNull();
  });

  it("list layout omits the allergen section when there are none", () => {
    render(<ItemLabels allergens={[]} dietary={["vegetarian"]} layout="list" />);
    expect(screen.getByRole("heading", { name: "Dietary" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Contains allergens" })).toBeNull();
  });
});
