// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PosMenuCategory } from "@/lib/pos/types";
import { FORMAT } from "./fixtures";
import { MenuPicker } from "./MenuPicker";

afterEach(cleanup);

const item = (id: string, name: string, available: boolean) => ({
  id,
  name,
  description: null,
  price_minor: 1000,
  currency: "RON",
  available,
});
const menu: PosMenuCategory[] = [
  {
    id: "c",
    name: "Mains",
    station: "kitchen",
    items: [item("a", "Steak", true), item("b", "Fish", false)],
  },
];

function setup(canToggle: boolean) {
  const onToggle = vi.fn();
  render(
    <MenuPicker
      menu={menu}
      format={FORMAT}
      readOnly={!canToggle}
      onAdd={() => {}}
      canToggleAvailable={canToggle}
      onToggleAvailable={onToggle}
    />,
  );
  return onToggle;
}

describe("MenuPicker sold-out switch", () => {
  it("offers Mark sold out and Mark available to a role that may write", () => {
    const onToggle = setup(true);
    fireEvent.click(screen.getByRole("button", { name: "Mark sold out: Steak" }));
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark available: Fish" }));
    expect(onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ id: "b" }));
  });

  it("shows no switch to a host, and a sold-out item still says Sold out", () => {
    setup(false);
    expect(screen.queryByRole("button", { name: /Mark (sold out|available)/ })).toBeNull();
    expect(screen.getByText("Sold out")).toBeTruthy();
  });
});
