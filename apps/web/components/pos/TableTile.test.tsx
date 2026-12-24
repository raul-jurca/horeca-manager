// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TABLE_STATE_LABELS, TABLE_STATE_TOKENS, type TableState } from "@/lib/domain/table-state";
import { TableTile } from "./TableTile";

const order = {
  id: "o",
  status: "open" as const,
  guest_count: 3,
  bill_requested_at: null,
  opened_at: "2026-12-24T10:00:00.000Z",
  version: 1,
  lineCounts: { draft: 0, sent: 0, preparing: 0, ready: 0, served: 0, voided: 0 },
};

describe("TableTile", () => {
  it.each(Object.keys(TABLE_STATE_TOKENS) as TableState[])(
    "shows the %s label as text and its token class",
    (state) => {
      render(
        <TableTile
          table={{ id: "t", label: "S1", seats: 4, order: state === "free" ? null : order }}
          state={state}
          elapsed={null}
          selected={false}
          onSelect={() => {}}
        />,
      );
      const tile = screen.getByRole("button");
      expect(tile.textContent).toContain(TABLE_STATE_LABELS[state]);
      expect(tile.className).toContain(`border-${TABLE_STATE_TOKENS[state]}`);
    },
  );

  it("shows label, seats, guests and the time seated for an occupied table", () => {
    render(
      <TableTile
        table={{ id: "t", label: "S2", seats: 2, order }}
        state="seated"
        elapsed="12 min"
        selected={false}
        onSelect={() => {}}
      />,
    );
    const text = screen.getByRole("button").textContent;
    expect(text).toContain("S2");
    expect(text).toContain("2 seats");
    expect(text).toContain("3 guests · 12 min");
  });

  it("shows no guests line for a free table", () => {
    render(
      <TableTile
        table={{ id: "t", label: "S1", seats: 1, order: null }}
        state="free"
        elapsed={null}
        selected={false}
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole("button").textContent).not.toContain("guest");
    expect(screen.getByRole("button").textContent).toContain("1 seat");
  });

  it("reports selection and calls onSelect with the table id", () => {
    const onSelect = vi.fn();
    render(
      <TableTile
        table={{ id: "t-9", label: "S1", seats: 4, order: null }}
        state="free"
        elapsed={null}
        selected
        onSelect={onSelect}
      />,
    );
    const tile = screen.getByRole("button");
    expect(tile.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(tile);
    expect(onSelect).toHaveBeenCalledWith("t-9");
  });
});
