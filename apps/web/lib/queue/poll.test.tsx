// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueuePollError } from "./poll-fetch";
import { usePoll } from "./poll";

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
}
const flush = () => act(async () => void (await Promise.resolve()));
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  setHidden(false);
});
afterEach(() => {
  vi.useRealTimers();
  setHidden(false);
});

describe("usePoll", () => {
  it("polls at once without initial data, then every interval", async () => {
    const fetcher = vi.fn().mockResolvedValue("a");
    const { result } = renderHook(() => usePoll(fetcher, { intervalMs: 10_000 }));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.current.data).toBe("a");
    await tick(10_000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await tick(10_000);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("shows the server render first and waits one interval for the first poll", async () => {
    const fetcher = vi.fn().mockResolvedValue("fresh");
    const { result } = renderHook(() =>
      usePoll(fetcher, { intervalMs: 5_000, initialData: "server" }),
    );
    expect(result.current.data).toBe("server");
    await tick(4_999);
    expect(fetcher).not.toHaveBeenCalled();
    await tick(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.current.data).toBe("fresh");
  });

  it("pauses while the document is hidden and polls at once when it is visible again", async () => {
    const fetcher = vi.fn().mockResolvedValue("x");
    renderHook(() => usePoll(fetcher, { intervalMs: 5_000, initialData: "s" }));
    setHidden(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await tick(60_000);
    expect(fetcher).not.toHaveBeenCalled();
    setHidden(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await tick(5_000);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not start a timer for a poll that finishes while hidden", async () => {
    let resolve!: (v: string) => void;
    const fetcher = vi.fn().mockImplementation(() => new Promise<string>((r) => (resolve = r)));
    renderHook(() => usePoll(fetcher, { intervalMs: 5_000 }));
    await flush();
    setHidden(true);
    await act(async () => resolve("late"));
    await tick(60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("refreshes at once on window focus", async () => {
    const fetcher = vi.fn().mockResolvedValue("x");
    renderHook(() => usePoll(fetcher, { intervalMs: 10_000, initialData: "s" }));
    act(() => void window.dispatchEvent(new Event("focus")));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("never runs two polls at once", async () => {
    let resolve!: (v: string) => void;
    const fetcher = vi.fn().mockImplementation(() => new Promise<string>((r) => (resolve = r)));
    renderHook(() => usePoll(fetcher, { intervalMs: 5_000 }));
    await flush();
    act(() => void window.dispatchEvent(new Event("focus")));
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => resolve("done"));
  });

  it("backs off to 30 s on errors, keeps the last good state, and recovers", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce("good")
      .mockRejectedValueOnce(new Error("x"))
      .mockRejectedValueOnce(new Error("x"))
      .mockRejectedValueOnce(new Error("x"))
      .mockRejectedValueOnce(new Error("x"))
      .mockResolvedValue("back");
    const { result } = renderHook(() => usePoll(fetcher, { intervalMs: 5_000 }));
    await flush();
    expect(result.current).toMatchObject({ data: "good", error: false });
    await tick(5_000); // failure 1 -> next in 10 s
    expect(result.current).toMatchObject({ data: "good", error: true });
    await tick(9_999);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await tick(1); // failure 2 -> next in 20 s
    expect(fetcher).toHaveBeenCalledTimes(3);
    await tick(20_000); // failure 3 -> next in 30 s
    expect(fetcher).toHaveBeenCalledTimes(4);
    await tick(29_999);
    expect(fetcher).toHaveBeenCalledTimes(4);
    await tick(1); // failure 4 -> capped at 30 s
    expect(fetcher).toHaveBeenCalledTimes(5);
    await tick(30_000); // success
    expect(result.current).toMatchObject({ data: "back", error: false });
    await tick(5_000); // back to the normal interval
    expect(fetcher).toHaveBeenCalledTimes(7);
  });

  it("stops after unmount and ignores a late answer", async () => {
    let resolve!: (v: string) => void;
    const fetcher = vi.fn().mockImplementation(() => new Promise<string>((r) => (resolve = r)));
    const { unmount } = renderHook(() => usePoll(fetcher, { intervalMs: 5_000 }));
    await flush();
    unmount();
    await act(async () => resolve("late"));
    await tick(60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("refresh() polls now", async () => {
    const fetcher = vi.fn().mockResolvedValue("x");
    const { result } = renderHook(() => usePoll(fetcher, { intervalMs: 10_000, initialData: "s" }));
    act(() => result.current.refresh());
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does nothing when disabled", async () => {
    const fetcher = vi.fn().mockResolvedValue("x");
    renderHook(() => usePoll(fetcher, { intervalMs: 5_000, enabled: false }));
    await tick(30_000);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("stops for good on a final answer (not_found) and keeps the last good state", async () => {
    const gone = new QueuePollError({ code: "not_found", message: "Not found." });
    const fetcher = vi.fn().mockResolvedValueOnce("good").mockRejectedValue(gone);
    const { result } = renderHook(() => usePoll(fetcher, { intervalMs: 5_000 }));
    await flush();
    await tick(5_000);
    expect(result.current).toMatchObject({ data: "good", error: true, terminal: "not_found" });
    await tick(120_000);
    act(() => void window.dispatchEvent(new Event("focus")));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps polling on a transient QueuePollError", async () => {
    const down = new QueuePollError({ code: "internal", message: "x" });
    const fetcher = vi.fn().mockRejectedValue(down);
    const { result } = renderHook(() => usePoll(fetcher, { intervalMs: 5_000 }));
    await flush();
    await tick(10_000);
    expect(result.current.terminal).toBeNull();
    expect(fetcher.mock.calls.length).toBeGreaterThan(1);
  });
});
