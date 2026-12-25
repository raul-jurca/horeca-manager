// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MenuAdminCategory } from "@/lib/manage/menu";
import { CategoryTabs } from "./CategoryTabs";

afterEach(cleanup);

const cat = (n: number, name: string): MenuAdminCategory => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  tenant_id: "00000000-0000-4000-8000-000000000099",
  name,
  sort_order: n,
  station: "kitchen",
  created_at: "",
  updated_at: "",
  item_count: n,
});
const categories = [cat(1, "Starters"), cat(2, "Mains"), cat(3, "Desserts")];

/** Lays the three tabs side by side: tab i spans x in [i*100, i*100+90]. */
function setup(onMove = vi.fn()) {
  HTMLElement.prototype.setPointerCapture = vi.fn();
  render(
    <CategoryTabs
      categories={categories}
      selectedId={null}
      total={6}
      disabled={false}
      onSelect={vi.fn()}
      onMove={onMove}
    />,
  );
  const handles = categories.map((c) =>
    document.querySelector<HTMLElement>(`[data-drag-handle="${c.id}"]`)!,
  );
  handles.forEach((h, i) => {
    h.parentElement!.getBoundingClientRect = () =>
      ({ left: i * 100, right: i * 100 + 90, top: 0, bottom: 44 }) as DOMRect;
  });
  return { handles, onMove };
}
const at = (x: number) => ({
  clientX: x,
  clientY: 20,
  pointerId: 1,
  pointerType: "touch",
  button: 0,
});

describe("CategoryTabs drag", () => {
  it("makes one move with the final index on drop, and says where it would land", () => {
    const { handles, onMove } = setup();
    fireEvent.pointerDown(handles[0]!, at(10));
    fireEvent.pointerMove(handles[0]!, at(150));
    fireEvent.pointerMove(handles[0]!, at(250));
    expect(screen.getByText(/Moving Starters: drop to place it at position 3 of 3/)).toBeTruthy();
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.pointerUp(handles[0]!, at(250));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(categories[0], 2);
    expect(screen.queryByText(/Moving Starters/)).toBeNull();
  });

  it("does nothing when dropped on its own tab, or when cancelled", () => {
    const { handles, onMove } = setup();
    fireEvent.pointerDown(handles[1]!, at(110));
    fireEvent.pointerUp(handles[1]!, at(120));
    fireEvent.pointerDown(handles[1]!, at(110));
    fireEvent.pointerMove(handles[1]!, at(10));
    fireEvent.pointerCancel(handles[1]!, at(10));
    expect(onMove).not.toHaveBeenCalled();
  });

  it("keeps the grips out of the keyboard path", () => {
    const { handles } = setup();
    for (const h of handles) expect(h.getAttribute("aria-hidden")).toBe("true");
  });
});
