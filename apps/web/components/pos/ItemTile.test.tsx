// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FORMAT } from "./fixtures";
import { ItemTile } from "./ItemTile";

const item = {
  id: "i1",
  name: "Papanași",
  description: null,
  price_minor: 2800,
  currency: "RON",
  available: true,
};

describe("ItemTile", () => {
  it("shows the name and the price in lei, and adds on tap", () => {
    const onAdd = vi.fn();
    render(<ItemTile format={FORMAT} item={item} onAdd={onAdd} />);
    const tile = screen.getByRole("button");
    expect(tile.textContent).toContain("Papanași");
    expect(tile.textContent).toContain("28,00");
    expect(tile.textContent).toContain("lei");
    fireEvent.click(tile);
    expect(onAdd).toHaveBeenCalledWith(item);
  });

  it("is disabled and says 'Sold out' in text when unavailable", () => {
    const onAdd = vi.fn();
    render(<ItemTile format={FORMAT} item={{ ...item, available: false }} onAdd={onAdd} />);
    const tile = screen.getByRole("button") as HTMLButtonElement;
    expect(tile.disabled).toBe(true);
    expect(tile.textContent).toContain("Sold out");
    fireEvent.click(tile);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("is disabled without 'Sold out' when read-only (host)", () => {
    render(<ItemTile format={FORMAT} item={item} readOnly onAdd={() => {}} />);
    const tile = screen.getByRole("button") as HTMLButtonElement;
    expect(tile.disabled).toBe(true);
    expect(tile.textContent).not.toContain("Sold out");
  });
});
