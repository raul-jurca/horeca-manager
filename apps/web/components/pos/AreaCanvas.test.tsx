// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import type { PosMapArea, PosMapTable } from "@/lib/pos/types";
import { AreaCanvas } from "./AreaCanvas";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const table = (over: Partial<PosMapTable>): PosMapTable => ({
  id: "t",
  label: "S1",
  seats: 4,
  shape: "square",
  width: 2,
  height: 2,
  pos_x: 0,
  pos_y: 0,
  order: null,
  ...over,
});

const area: PosMapArea = {
  id: "a",
  name: "Salon",
  grid_width: 20,
  grid_height: 12,
  tables: [
    table({ id: "t10", label: "S10", pos_x: 8, pos_y: 4 }),
    table({ id: "t2", label: "S2", pos_x: 4 }),
    table({ id: "t1", label: "S1" }),
    table({ id: "r", label: "S5", shape: "rectangle", width: 3, pos_y: 6 }),
    table({ id: "b1", label: "B1", shape: "stool", width: 1, height: 1, seats: 1, pos_x: 15 }),
  ],
  elements: [
    { id: "e1", kind: "bar", pos_x: 16, pos_y: 2, width: 2, height: 8, label: "Bar" },
    { id: "e2", kind: "wall", pos_x: 0, pos_y: 11, width: 20, height: 1, label: null },
    { id: "e3", kind: "entrance", pos_x: 9, pos_y: 11, width: 3, height: 1, label: "Entrance" },
  ],
};

function renderCanvas() {
  return render(
    <AreaCanvas area={area} selectedId={null} onSelect={() => {}} elapsedLabel={() => null} />,
  );
}

describe("AreaCanvas", () => {
  it("draws every table and stool from its data", () => {
    renderCanvas();
    const buttons = screen.getAllByTestId("map-table");
    expect(buttons).toHaveLength(5);
    expect(buttons.map((b) => b.dataset.shape).sort()).toEqual([
      "rectangle",
      "square",
      "square",
      "square",
      "stool",
    ]);
  });

  it("orders tables by label in the DOM (focus order), numbers naturally", () => {
    renderCanvas();
    const labels = screen
      .getAllByRole("button")
      .map((b) => b.querySelector(".font-semibold")!.textContent);
    expect(labels).toEqual(["B1", "S1", "S2", "S5", "S10"]);
  });

  it("draws bar, wall and entrance under the tables, hidden from assistive technology", () => {
    renderCanvas();
    const elements = screen.getAllByTestId("map-element");
    expect(elements.map((e) => e.dataset.kind).sort()).toEqual(["bar", "entrance", "wall"]);
    for (const e of elements) expect(e.closest('[aria-hidden="true"]')).not.toBeNull();
    // the scenery layer comes before the tables, so tables paint on top
    const layer = elements[0]!.parentElement!;
    expect(layer.nextElementSibling?.tagName).toBe("BUTTON");
    expect(within(layer).queryAllByRole("button")).toHaveLength(0);
    expect(layer.textContent).toContain("Bar");
    expect(layer.textContent).toContain("Entrance");
  });

  it("does not make elements interactive", () => {
    renderCanvas();
    expect(screen.getAllByTestId("map-element").every((e) => e.tagName === "DIV")).toBe(true);
  });

  it("sizes the canvas to the grid at no less than 44 px per unit", () => {
    renderCanvas();
    const viewport = screen.getByTestId("map-viewport");
    const canvas = viewport.firstElementChild as HTMLElement;
    expect(Number.parseFloat(canvas.style.width) / area.grid_width).toBeGreaterThanOrEqual(44);
    expect(Number.parseFloat(canvas.style.height) / area.grid_height).toBeGreaterThanOrEqual(44);
  });
});

describe("AreaCanvas: the Calling marker (spec 008 AC 26)", () => {
  const href = (id: string) => `/r/bistro/pos/requests?table=${id}`;
  const withCalling = (ids: string[]) =>
    render(
      <AreaCanvas
        area={area}
        selectedId={null}
        onSelect={() => {}}
        elapsedLabel={() => null}
        calling={{ ids: new Set(ids), href }}
      />,
    );

  it("marks only the calling tables, with a link to the inbox at that table", () => {
    withCalling(["t2", "b1"]);
    const markers = screen.getAllByTestId("calling-marker");
    expect(markers).toHaveLength(2);
    const t2 = screen.getByRole("link", { name: "Table S2 is calling. Open the request." });
    expect(t2.getAttribute("href")).toBe("/r/bistro/pos/requests?table=t2");
  });

  it("is an icon and the word, never colour alone: visible on a wide table, for screen readers on a small one", () => {
    withCalling(["r", "t1"]);
    const wide = screen.getByRole("link", { name: /Table S5 is calling/ });
    expect(within(wide).getByText("Calling").className).not.toContain("sr-only");
    const small = screen.getByRole("link", { name: /Table S1 is calling/ });
    expect(within(small).getByText("Calling").className).toContain("sr-only");
    expect(wide.querySelector("svg")).not.toBeNull();
  });

  it("is a touch target of at least 44 px and sits beside the tile's own button, not inside it", () => {
    withCalling(["t1"]);
    const marker = screen.getByTestId("calling-marker");
    expect(marker.className).toContain("min-h-11");
    expect(marker.className).toContain("min-w-11");
    expect(marker.closest("button")).toBeNull();
  });

  it("leaves the tiles and their state untouched, and draws nothing without the prop", () => {
    renderCanvas();
    expect(screen.queryAllByTestId("calling-marker")).toHaveLength(0);
    withCalling([]);
    expect(screen.queryAllByTestId("calling-marker")).toHaveLength(0);
  });
});
