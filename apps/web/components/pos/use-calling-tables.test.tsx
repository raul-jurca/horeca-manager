// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestsSummary } from "@/lib/requests/types";

const m = vi.hoisted(() => ({
  summary: vi.fn(),
  signal: undefined as undefined | { onChange: () => void; onSubscribed: () => void },
}));

vi.mock("@/app/r/[tenant]/pos/requests/actions", () => ({ getRequestsSummaryAction: m.summary }));
vi.mock("@/components/requests/RequestsLive", () => ({
  useRequestsSignal: (h: { onChange: () => void; onSubscribed: () => void }) => {
    m.signal = h;
    return "live";
  },
}));

import { useCallingTables } from "./use-calling-tables";

const at = (min: number) => new Date(Date.UTC(2026, 11, 26, 12, min)).toISOString();
const initial: RequestsSummary = {
  open: 2,
  calling: [{ table_id: "t1", expires_at: at(30) }],
  serverTime: at(0),
};

function Probe({ summary }: { summary: RequestsSummary | null }) {
  const ids = useCallingTables("bistro", summary);
  return <p data-testid="ids">{[...ids].sort().join(",")}</p>;
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("useCallingTables (spec 008 AC 26)", () => {
  it("starts from the page's read", () => {
    render(<Probe summary={initial} />);
    expect(screen.getByTestId("ids").textContent).toBe("t1");
  });

  it("refetches on a requests signal and shows the new tables", async () => {
    m.summary.mockResolvedValue({
      ok: true,
      data: { open: 2, calling: [{ table_id: "t2", expires_at: at(40) }], serverTime: at(1) },
    });
    render(<Probe summary={initial} />);
    await act(async () => m.signal!.onChange());
    expect(m.summary).toHaveBeenCalledWith("bistro");
    expect(screen.getByTestId("ids").textContent).toBe("t2");
  });

  it("keeps the markers when a refetch fails or is refused", async () => {
    render(<Probe summary={initial} />);
    m.summary.mockRejectedValue(new Error("offline"));
    await act(async () => m.signal!.onChange());
    m.summary.mockResolvedValue({ ok: false, error: { code: "internal", message: "x" } });
    await act(async () => m.signal!.onSubscribed());
    expect(screen.getByTestId("ids").textContent).toBe("t1");
  });

  it("shows no marker whose request has already expired by the database clock", () => {
    const expired: RequestsSummary = {
      ...initial,
      calling: [{ table_id: "t1", expires_at: at(-5) }],
    };
    render(<Probe summary={expired} />);
    expect(screen.getByTestId("ids").textContent).toBe("");
  });

  it("reads nothing and marks nothing without the inbox (no role or plan)", async () => {
    render(<Probe summary={null} />);
    await act(async () => m.signal!.onChange());
    expect(m.summary).not.toHaveBeenCalled();
    expect(screen.getByTestId("ids").textContent).toBe("");
  });
});
