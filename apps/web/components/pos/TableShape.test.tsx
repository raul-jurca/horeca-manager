// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { computeMapLayout } from "@/lib/domain/map-geometry";
import { TABLE_STATE_LABELS, TABLE_STATE_TOKENS, type TableState } from "@/lib/domain/table-state";
import type { PosMapTable } from "@/lib/pos/types";
import { TableShape } from "./TableShape";

const order = {
  id: "o",
  status: "open" as const,
  guest_count: 3,
  bill_requested_at: null,
  opened_at: "2026-12-24T10:00:00.000Z",
  version: 1,
  lineCounts: { draft: 0, sent: 0, preparing: 0, ready: 0, served: 0, voided: 0 },
};

function make(over: Partial<PosMapTable> = {}): PosMapTable {
  return {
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
  };
}

function renderShape(
  table: PosMapTable,
  state: TableState,
  extra: {
    elapsed?: string | null;
    selected?: boolean;
    reservedAt?: string | null;
    onSelect?: (id: string) => void;
  } = {},
  viewport = { width: 880, height: 616 },
) {
  const [box] = computeMapLayout(
    { grid_width: 20, grid_height: 14, tables: [table], elements: [] },
    viewport,
  ).tables;
  return render(
    <TableShape
      table={table}
      box={box!}
      state={state}
      elapsed={extra.elapsed ?? null}
      reservedAt={extra.reservedAt ?? null}
      selected={extra.selected ?? false}
      onSelect={extra.onSelect ?? (() => {})}
    />,
  );
}

describe("TableShape", () => {
  it.each(Object.keys(TABLE_STATE_TOKENS) as TableState[])(
    "shows the %s state as text and as a ring in its token, on every shape",
    (state) => {
      const shapes: Partial<PosMapTable>[] = [
        { shape: "square" },
        { shape: "rectangle", width: 3 },
        { shape: "stool", width: 1, height: 1, seats: 1 },
      ];
      for (const shape of shapes) {
        const { unmount } = renderShape(
          make({ ...shape, order: state === "free" ? null : order }),
          state,
        );
        const button = screen.getByRole("button");
        expect(button.textContent).toContain(TABLE_STATE_LABELS[state]);
        expect(button.dataset.state).toBe(state);
        expect(button.innerHTML).toContain(`border-${TABLE_STATE_TOKENS[state]}`);
        expect(button.querySelector("svg")).not.toBeNull(); // the state icon
        unmount();
      }
    },
  );

  it("shows label, seats, guests and the time seated on a rectangle, spelled out", () => {
    renderShape(make({ label: "S6", seats: 8, shape: "rectangle", width: 4, order }), "seated", {
      elapsed: "12 min",
    });
    const text = screen.getByRole("button").textContent;
    expect(text).toContain("S6");
    expect(text).toContain("8 seats");
    expect(text).toContain("Seated");
    expect(text).toContain("3 guests · 12 min");
  });

  it("shortens the guests line on a narrow square but keeps the words for screen readers", () => {
    renderShape(make({ seats: 2, order }), "seated", { elapsed: "5 min" });
    const button = screen.getByRole("button");
    expect(button.textContent).toContain("2 seats");
    expect(button.textContent).toContain("Seated");
    expect(button.textContent).toContain("3 guests · 5 min");
    // visually just "3 · 5 min": the word sits in an sr-only span
    const hidden = [...button.querySelectorAll(".sr-only")].map((e) => e.textContent);
    expect(hidden).toEqual(["Seated", " guests"]);
  });

  describe("reserved badge (spec 004 AC 11)", () => {
    it("spells out 'Reserved 20:30' as text with a clock icon on a wide tile", () => {
      renderShape(make({ label: "S6", seats: 8, shape: "rectangle", width: 4 }), "free", {
        reservedAt: "20:30",
      });
      const badge = screen.getByTestId("reserved-badge");
      expect(badge.textContent).toBe("Reserved 20:30");
      expect(badge.querySelector("svg")).not.toBeNull();
      expect(screen.getByRole("button").textContent).toContain("Free");
    });

    it("shows the time with a clock on a narrow tile, the word 'Reserved' kept for screen readers", () => {
      renderShape(make({ seats: 2 }), "free", { reservedAt: "20:30" });
      const badge = screen.getByTestId("reserved-badge");
      expect(badge.querySelector("span[aria-hidden]")?.textContent).toBe("20:30");
      expect(badge.querySelector(".sr-only")?.textContent).toBe("Reserved 20:30");
    });

    it("is in the accessible text of a stool", () => {
      renderShape(make({ shape: "stool", width: 1, height: 1, seats: 1, label: "B3" }), "free", {
        reservedAt: "20:30",
      });
      expect(screen.getByRole("button").textContent).toContain("Reserved 20:30");
    });

    it("shows nothing without a booking", () => {
      renderShape(make(), "free");
      expect(screen.queryByTestId("reserved-badge")).toBeNull();
      expect(screen.getByRole("button").textContent).not.toContain("Reserved");
    });
  });

  it("shows no guests line for a free table", () => {
    renderShape(make({ seats: 1 }), "free");
    const text = screen.getByRole("button").textContent;
    expect(text).not.toContain("guest");
    expect(text).toContain("1 seat");
  });

  describe("stool", () => {
    const stool = { shape: "stool" as const, width: 1, height: 1, seats: 1, label: "B3" };

    it("shows only its label and the state icon; details are in the side panel", () => {
      renderShape(make({ ...stool, order }), "seated", { elapsed: "12 min" });
      const button = screen.getByRole("button");
      expect(button.querySelector("svg")).not.toBeNull();
      expect(button.textContent).toContain("B3");
      // the guests and time are not drawn
      expect(button.textContent).not.toContain("guests");
      expect(button.textContent).not.toContain("12 min");
      // the state word is still there for assistive technology
      expect(button.querySelector(".sr-only")?.textContent).toContain("Seated");
    });

    it("is a touch target of at least 44 px even though it is drawn smaller", () => {
      renderShape(make(stool), "free", {}, { width: 100, height: 100 });
      const button = screen.getByRole("button");
      expect(Number.parseFloat(button.style.width)).toBeGreaterThanOrEqual(44);
      expect(Number.parseFloat(button.style.height)).toBeGreaterThanOrEqual(44);
      const drawn = button.querySelector<HTMLElement>("span")!;
      expect(Number.parseFloat(drawn.style.width)).toBeLessThan(44);
      expect(button.dataset.shape).toBe("stool");
    });
  });

  it("makes every shape at least 44 px square to touch", () => {
    renderShape(make(), "free");
    const button = screen.getByRole("button");
    expect(Number.parseFloat(button.style.width)).toBeGreaterThanOrEqual(44);
    expect(Number.parseFloat(button.style.height)).toBeGreaterThanOrEqual(44);
  });

  it("reports selection and calls onSelect with the table id", () => {
    const onSelect = vi.fn();
    renderShape(make({ id: "t-9" }), "free", { selected: true, onSelect });
    const button = screen.getByRole("button");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith("t-9");
  });
});
