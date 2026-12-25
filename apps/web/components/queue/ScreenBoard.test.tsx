// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QueueScreenRow } from "@repo/shared";
import type { ScreenSnapshot } from "@/lib/queue/poll-fetch";
import { inputs, screenSnapshot } from "./fixtures";

let polled: ScreenSnapshot | null = null;
let pollError = false;
vi.mock("@/lib/queue/poll", () => ({
  useQueueScreen: ({ initialData }: { initialData: ScreenSnapshot }) => ({
    data: polled ?? initialData,
    error: pollError,
    terminal: null,
    refresh: () => {},
  }),
}));

import { ScreenBoard } from "./ScreenBoard";

const waiting = (n: number, over: Partial<QueueScreenRow> = {}): QueueScreenRow => ({
  kind: "waiting",
  first_name: `Guest${n}`,
  party: 2,
  table_label: null,
  queue_position: n,
  ...over,
});
const called = (name: string, table: string | null): QueueScreenRow => ({
  kind: "called",
  first_name: name,
  party: 2,
  table_label: table,
  queue_position: null,
});

const view = (snapshot: ScreenSnapshot) =>
  render(
    <ScreenBoard
      slug="bistro"
      restaurantName="Bistro"
      initial={snapshot}
      qrSrc="data:image/svg+xml;base64,AA=="
    />,
  );

beforeEach(() => {
  polled = null;
  pollError = false;
});

describe("ScreenBoard", () => {
  it("shows the called group with party and table, prominently", () => {
    view(screenSnapshot({ rows: [called("Radu", "12")] }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Please come in");
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Radu");
    expect(status.textContent).toContain("2 guests · table 12");
  });

  it("lists every called group, and says so when nobody is called", () => {
    const { unmount } = view(screenSnapshot({ rows: [called("Radu", "12"), called("Ana", null)] }));
    expect(within(screen.getByRole("status")).getAllByRole("listitem")).toHaveLength(2);
    unmount();
    view(screenSnapshot());
    expect(screen.getByRole("status").textContent).toBe("Nobody is called right now");
  });

  it("shows only the first five waiting groups, in order, with their estimates", () => {
    const rows = [7, 6, 5, 4, 3, 2, 1].map((n) => waiting(n));
    view(
      screenSnapshot({
        rows,
        inputs: inputs({
          entries: rows.map((r) => ({ party: 2, area_id: null, position: r.queue_position! })),
        }),
        estimates: [
          { position: 1, eta_minutes: 20 },
          { position: 2, eta_minutes: 80 },
          { position: 3, eta_minutes: null },
        ],
      }),
    );
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining("Guest1"),
      expect.stringContaining("Guest2"),
      expect.stringContaining("Guest3"),
      expect.stringContaining("Guest4"),
      expect.stringContaining("Guest5"),
    ]);
    expect(items[0]!.textContent).toContain("~20 min");
    expect(items[1]!.textContent).toContain("~1 h 20 min");
    expect(items[2]!.textContent).toContain("Ask the staff");
    expect(screen.queryByText("Guest6")).toBeNull();
  });

  it("has an empty state, the QR code and the current wait", () => {
    view(screenSnapshot());
    expect(screen.getByText("Nobody is waiting")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "QR code that opens the queue page" }).getAttribute("src"),
    ).toMatch(/^data:image\/svg\+xml/);
    expect(screen.getByText("Scan to join the queue")).toBeTruthy();
    expect(screen.getByText("Wait now: 20 min")).toBeTruthy();
  });

  it("says it is reconnecting while a poll fails, and keeps the last data", () => {
    pollError = true;
    view(screenSnapshot({ rows: [called("Radu", "12")] }));
    expect(screen.getByText(/Reconnecting/)).toBeTruthy();
    expect(screen.getByText("Radu")).toBeTruthy();
  });
});
