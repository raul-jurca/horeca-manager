// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => ({ release: null as null | (() => void) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    // A refresh that stays pending until the test releases it.
    refresh: () =>
      new Promise<void>((resolve) => {
        refresh.release = resolve;
      }),
  }),
}));

import { StatsRefresh } from "./StatsRefresh";

afterEach(cleanup);

describe("StatsRefresh", () => {
  it("says Updating… next to the link while the refresh runs, and nothing before", async () => {
    render(<StatsRefresh href="?period=today" />);
    expect(screen.getByRole("status").textContent).toBe("");
    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: "Refresh" }));
    });
    expect(screen.getByRole("status").textContent).toBe("Updating…");
    expect(screen.getByRole("link", { name: "Refresh" })).toBeTruthy();
  });
});
