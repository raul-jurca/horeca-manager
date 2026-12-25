// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StationPanel, StationSkeleton } from "./StationSkeleton";

afterEach(cleanup);

describe("StationSkeleton", () => {
  it("is one busy region with a status label, inside the same dark panel as the display", () => {
    const { container } = render(<StationSkeleton />);
    const panel = container.firstElementChild!;
    expect(panel.getAttribute("data-theme")).toBe("dark");
    expect(panel.className).toBe(
      render(<StationPanel>x</StationPanel>).container.firstElementChild!.className,
    );
    expect(screen.getByTestId("loading-region").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Loading tickets…");
  });

  it("draws three columns of tickets and no status or lateness", () => {
    const { container } = render(<StationSkeleton />);
    expect(container.querySelectorAll("article")).toHaveLength(4);
    expect(container.textContent).not.toMatch(/Late|Ready|Start/);
  });
});
