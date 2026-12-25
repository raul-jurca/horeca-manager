// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  opts: null as null | { tenantId: string; onChange: () => void; onSubscribed: () => void },
}));
vi.mock("@/lib/realtime/use-reservations-channel", () => ({
  useReservationsChannel: (o: NonNullable<typeof m.opts>) => {
    m.opts = o;
    return "live";
  },
}));

import { BADGE_REFRESH_MS, ReservedBadgeSync } from "./ReservedBadgeSync";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("ReservedBadgeSync", () => {
  it("refreshes on a reservation event and when the channel subscribes", () => {
    const refresh = vi.fn();
    render(<ReservedBadgeSync tenantId="t" onRefresh={refresh} />);
    m.opts!.onChange();
    m.opts!.onSubscribed();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("refreshes every 60 s and stops after unmount", () => {
    const refresh = vi.fn();
    const { unmount } = render(<ReservedBadgeSync tenantId="t" onRefresh={refresh} />);
    act(() => void vi.advanceTimersByTime(BADGE_REFRESH_MS * 2));
    expect(refresh).toHaveBeenCalledTimes(2);
    unmount();
    act(() => void vi.advanceTimersByTime(BADGE_REFRESH_MS * 2));
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
