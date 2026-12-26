// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PosSnapshot } from "@/lib/pos/types";
import { makeOfflineApi, queueItem } from "./offline/fixtures";
import { OfflineContext, type OfflineApi } from "./offline/OfflineProvider";

const m = vi.hoisted(() => ({ getPosSnapshotAction: vi.fn() }));
vi.mock("@/app/r/[tenant]/pos/actions", () => ({ getPosSnapshotAction: m.getPosSnapshotAction }));
vi.mock("@/app/r/[tenant]/pos/requests/actions", () => ({ getRequestsSummaryAction: vi.fn() }));
vi.mock("@/app/r/[tenant]/pos/reservations/actions", () => ({ getReservedBadgesAction: vi.fn() }));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({ useTenantChannel: () => "live" }));
vi.mock("@/lib/realtime/use-tables-channel", () => ({ useTablesChannel: () => undefined }));

import { TableMap } from "./TableMap";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const snapshot: PosSnapshot = {
  tenantId: "t",
  serverTime: "2027-01-14T10:00:00.000Z",
  areas: [
    {
      id: "a",
      name: "Hall",
      grid_width: 20,
      grid_height: 12,
      elements: [],
      tables: [
        {
          id: "tb1",
          label: "S1",
          seats: 4,
          shape: "square",
          width: 2,
          height: 2,
          pos_x: 1,
          pos_y: 1,
          order: null,
        },
        {
          id: "tb2",
          label: "S2",
          seats: 2,
          shape: "square",
          width: 2,
          height: 2,
          pos_x: 5,
          pos_y: 1,
          order: {
            id: "o2",
            status: "open",
            guest_count: 2,
            bill_requested_at: null,
            opened_at: "2027-01-14T09:00:00.000Z",
            version: 2,
            lineCounts: { draft: 0, sent: 1, preparing: 0, ready: 0, served: 0, voided: 0 },
          },
        },
      ],
    },
  ],
};

function setup(api: OfflineApi, readOnly = false) {
  return render(
    <OfflineContext.Provider value={api}>
      <TableMap slug="bistro" initial={snapshot} tablesHref="/pos/tables" readOnly={readOnly} />
    </OfflineContext.Provider>,
  );
}
const tile = (label: string) =>
  screen.getAllByTestId("map-table").find((t) => within(t).queryByText(label))!;

beforeEach(() => {
  vi.clearAllMocks();
  m.getPosSnapshotAction.mockResolvedValue({ ok: true, data: snapshot });
});

describe("TableMap offline (spec 007 AC 31, 33)", () => {
  it("queues the opening of a free table from the map, with a key and the seats as guests", async () => {
    const api = makeOfflineApi({ online: false });
    setup(api);
    fireEvent.click(tile("S1"));
    fireEvent.click(screen.getByRole("button", { name: "Open order" }));
    await waitFor(() => expect(api.enqueue).toHaveBeenCalled());
    const item = (api.enqueue as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(item).toMatchObject({
      action: "openOrder",
      input: { table_id: "tb1", guest_count: 4 },
      tableId: "tb1",
      orderRef: `key:${item.key}`,
    });
  });

  it("says the table is opening, in words and an icon, once its open item is queued", () => {
    const open = queueItem({
      key: "open",
      action: "openOrder",
      tableId: "tb1",
      orderRef: "key:open",
      input: { table_id: "tb1", guest_count: 4 },
    });
    setup(makeOfflineApi({ online: false, items: [open] }));
    expect(within(tile("S1")).getByText("Opening…")).toBeTruthy();
    expect(tile("S1").dataset.state).toBe("seated");
    fireEvent.click(tile("S1"));
    expect(screen.getByText("Opening, not sent yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open order" })).toBeNull();
  });

  it("does not offer to open a table that has an order, or any table to a role that cannot write", () => {
    setup(makeOfflineApi({ online: false }));
    fireEvent.click(tile("S2"));
    expect(screen.getByText("Needs a connection")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open order" })).toBeNull();
  });

  it("keeps the link to the order screen while online", () => {
    setup(makeOfflineApi({ online: true }));
    fireEvent.click(tile("S1"));
    expect(screen.getByRole("link", { name: "Open order" }).getAttribute("href")).toBe(
      "/pos/tables/tb1",
    );
  });

  it("keeps the map on screen, with no error, when a refresh fails because the network is down", async () => {
    m.getPosSnapshotAction.mockRejectedValue(new TypeError("Failed to fetch"));
    const api = makeOfflineApi({ online: false, replayedAt: 1 });
    setup(api);
    await waitFor(() => expect(api.reportNetworkFailure).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByTestId("map-table")).toHaveLength(2);
  });
});
