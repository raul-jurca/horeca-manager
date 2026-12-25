// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoadingRegion } from "./LoadingRegion";
import { Skeleton } from "./Skeleton";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("LoadingRegion", () => {
  it("is busy, has one status label and wraps the skeleton", () => {
    render(
      <LoadingRegion what="orders" className="space-y-3">
        <Skeleton.Line />
      </LoadingRegion>,
    );
    const region = screen.getByTestId("loading-region");
    expect(region.getAttribute("aria-busy")).toBe("true");
    const status = screen.getAllByRole("status");
    expect(status).toHaveLength(1);
    expect(status[0]!.textContent).toBe("Loading orders…");
    expect(status[0]!.className).toContain("sr-only");
    const wrapper = screen.getByTestId("skeleton");
    expect(wrapper.className).toContain("skeleton-appear");
    expect(wrapper.className).toContain("space-y-3");
    expect(wrapper.querySelector("[aria-hidden=true]")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("switches to 'Still loading…' with Try again after 10 s, not before", () => {
    render(
      <LoadingRegion what="the menu">
        <Skeleton.Line />
      </LoadingRegion>,
    );
    act(() => void vi.advanceTimersByTime(9_999));
    expect(screen.getByRole("status").textContent).toBe("Loading the menu…");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.getByRole("status").textContent).toBe("Still loading…");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("reloads the document on Try again", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    render(
      <LoadingRegion what="orders">
        <Skeleton.Line />
      </LoadingRegion>,
    );
    act(() => void vi.advanceTimersByTime(10_000));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("clears the timer on unmount", () => {
    const clear = vi.spyOn(globalThis, "clearTimeout");
    const { unmount } = render(
      <LoadingRegion what="orders">
        <Skeleton.Line />
      </LoadingRegion>,
    );
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(clear).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
