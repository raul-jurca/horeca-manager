// @vitest-environment jsdom
import type { OrderLine } from "@repo/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BILL_COPY } from "@/lib/copy/pos";
import type { QueueItem } from "@/lib/offline/types";
import type { PosOrderDetail } from "@/lib/pos/types";
import { FORMAT, makeLine, makeOrder } from "./fixtures";
import { makeOfflineApi, queueItem } from "./offline/fixtures";
import { OfflineContext, type OfflineApi } from "./offline/OfflineProvider";

const m = vi.hoisted(() => ({
  addLine: vi.fn(),
  editLine: vi.fn(),
  openOrder: vi.fn(),
  sendOrder: vi.fn(),
  getOrderDetailAction: vi.fn(),
}));
vi.mock("@/app/r/[tenant]/pos/actions", () => ({
  addLine: m.addLine,
  cancelOrder: vi.fn(),
  editLine: m.editLine,
  getOrderDetailAction: m.getOrderDetailAction,
  openOrder: m.openOrder,
  removeLine: vi.fn(),
  sendOrder: m.sendOrder,
  setBillRequested: vi.fn(),
  setGuestCount: vi.fn(),
  setLineStatus: vi.fn(),
  voidLine: vi.fn(),
}));
vi.mock("@/app/r/[tenant]/pos/bill-actions", () => ({ setMenuItemAvailable: vi.fn() }));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({ useTenantChannel: () => "live" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { OrderScreen } from "./OrderScreen";

const menu = [
  {
    id: "c1",
    name: "Soups",
    station: "kitchen" as const,
    items: [
      {
        id: "i1",
        name: "Soup",
        description: null,
        price_minor: 2000,
        currency: "RON",
        available: true,
      },
    ],
  },
];
const ORDER_ID = makeOrder().id;

const detail = (lines: OrderLine[], withOrder = true): PosOrderDetail => ({
  tenantId: "t",
  format: FORMAT,
  serverTime: "2027-01-14T10:00:00.000Z",
  table: { id: "tb", label: "S1", seats: 4, area_id: "a" },
  order: withOrder ? makeOrder({ version: 5 }) : null,
  openerName: withOrder ? "Andrei P." : null,
  lines,
  menu,
});

function setup(initial: PosOrderDetail, api: OfflineApi) {
  return render(
    <OfflineContext.Provider value={api}>
      <OrderScreen slug="bistro" initial={initial} role="waiter" mapHref="/pos" />
    </OfflineContext.Provider>,
  );
}
const offlineApi = (over: Partial<OfflineApi> = {}) =>
  makeOfflineApi({ online: false, shouldQueue: () => true, ...over });
const enqueued = (api: OfflineApi): QueueItem[] =>
  (api.enqueue as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);

beforeEach(() => {
  vi.clearAllMocks();
  m.getOrderDetailAction.mockResolvedValue({ ok: true, data: detail([]) });
});

describe("OrderScreen offline (spec 007 AC 31, 33)", () => {
  it("queues a tapped item instead of calling the server, naming the order", async () => {
    const api = offlineApi();
    setup(detail([]), api);
    fireEvent.click(screen.getByRole("button", { name: /^Soup(?!s)/ }));
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(1));
    expect(m.addLine).not.toHaveBeenCalled();
    const [item] = enqueued(api);
    expect(item).toMatchObject({
      action: "addLine",
      tableId: "tb",
      tableLabel: "S1",
      orderRef: `id:${ORDER_ID}`,
      input: { order_id: ORDER_ID, menu_item_id: "i1", quantity: 1, note: null },
    });
    expect(item!.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("queues 'send' with the order only: the version is read when it is replayed", async () => {
    const api = offlineApi();
    setup(detail([makeLine()]), api);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(api.enqueue).toHaveBeenCalled());
    expect(m.sendOrder).not.toHaveBeenCalled();
    expect(enqueued(api)[0]).toMatchObject({ action: "sendOrder", input: { order_id: ORDER_ID } });
    expect(enqueued(api)[0]!.input).not.toHaveProperty("expected_version");
  });

  it("opens a free table with a key, without calling the server", async () => {
    const api = offlineApi();
    setup(detail([], false), api);
    fireEvent.click(screen.getByRole("button", { name: "Open order" }));
    await waitFor(() => expect(api.enqueue).toHaveBeenCalled());
    expect(m.openOrder).not.toHaveBeenCalled();
    const [item] = enqueued(api);
    expect(item).toMatchObject({
      action: "openOrder",
      input: { table_id: "tb", guest_count: 4 },
      orderRef: `key:${item!.key}`,
    });
  });

  it("opens online with a key, and joins the table's open order when another device opened it first", async () => {
    m.openOrder.mockResolvedValueOnce({
      ok: false,
      error: { code: "table_opened_elsewhere", message: "elsewhere", detail: "o2" },
    });
    m.openOrder.mockResolvedValueOnce({ ok: true, data: { id: "o2" } });
    setup(detail([], false), offlineApi({ online: true, shouldQueue: () => false }));
    fireEvent.click(screen.getByRole("button", { name: "Open order" }));
    await waitFor(() => expect(m.openOrder).toHaveBeenCalledTimes(2));
    expect(m.openOrder.mock.calls[0]![1]).toMatchObject({
      table_id: "tb",
      client_key: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(m.openOrder.mock.calls[1]![1]).not.toHaveProperty("client_key");
  });

  it("changes a queued line on its own queued add, with no edit item", async () => {
    const queuedAdd = queueItem({
      key: "add1",
      input: { order_id: ORDER_ID, menu_item_id: "i1", quantity: 1, note: null },
      orderRef: `id:${ORDER_ID}`,
    });
    const api = offlineApi({ items: [queuedAdd] });
    setup(detail([]), api);
    fireEvent.click(screen.getByRole("button", { name: /Increase quantity of Soup/ }));
    await waitFor(() =>
      expect(api.patchAdd).toHaveBeenCalledWith("add1", { quantity: 2, note: null }),
    );
    expect(api.enqueue).not.toHaveBeenCalled();
  });

  it("raises a queued line's quantity when the same item is tapped again", async () => {
    const queuedAdd = queueItem({
      key: "add1",
      input: { order_id: ORDER_ID, menu_item_id: "i1", quantity: 1, note: null },
      orderRef: `id:${ORDER_ID}`,
    });
    const api = offlineApi({ items: [queuedAdd] });
    setup(detail([]), api);
    fireEvent.click(screen.getByRole("button", { name: /^Soup(?!s)/ }));
    await waitFor(() => expect(api.patchAdd).toHaveBeenCalledWith("add1", { quantity: 2 }));
  });

  it("shows queued lines with 'Not sent', a queued send as not at the kitchen, and no second Send", () => {
    const items = [
      queueItem({ key: "a", orderRef: `id:${ORDER_ID}` }),
      queueItem({
        key: "s",
        seq: 2,
        action: "sendOrder",
        input: { order_id: ORDER_ID },
        orderRef: `id:${ORDER_ID}`,
      }),
    ];
    setup(detail([]), offlineApi({ items }));
    expect(screen.getAllByText("Not sent").length).toBe(1);
    expect(screen.getByText("Not sent to the kitchen yet")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("disables what needs a connection and says so once", () => {
    setup(detail([makeLine({ status: "sent" })]), offlineApi());
    expect(screen.getByText(/^Needs a connection/)).toBeTruthy();
    for (const name of [
      "Bill requested",
      "Cancel order",
      "Fewer guests",
      "More guests",
      "Served",
    ]) {
      const button = screen.queryByRole("button", { name }) as HTMLButtonElement | null;
      if (button) expect(button.disabled, name).toBe(true);
    }
    expect(
      (screen.getByRole("button", { name: BILL_COPY.openBill }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.queryByRole("link", { name: BILL_COPY.openBill })).toBeNull();
  });

  it("does not show a failed refresh as an error while offline", async () => {
    m.getOrderDetailAction.mockRejectedValue(new TypeError("Failed to fetch"));
    setup(detail([]), offlineApi());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("OrderScreen when the network fails under a write", () => {
  const online = () => makeOfflineApi({ online: true, shouldQueue: () => false });

  it("counts a failed fetch as offline and queues the same write with the same key", async () => {
    m.addLine.mockRejectedValue(new TypeError("Failed to fetch"));
    const api = online();
    setup(detail([]), api);
    fireEvent.click(screen.getByRole("button", { name: /^Soup(?!s)/ }));
    await waitFor(() => expect(api.enqueue).toHaveBeenCalled());
    expect(api.reportNetworkFailure).toHaveBeenCalledTimes(1);
    const sent = m.addLine.mock.calls[0]![1] as { client_key: string };
    expect(enqueued(api)[0]!.key).toBe(sent.client_key);
  });

  it("does not count a server error as offline and queues nothing", async () => {
    m.addLine.mockRejectedValue(new Error("An unexpected response was received from the server."));
    const api = online();
    setup(detail([]), api);
    fireEvent.click(screen.getByRole("button", { name: /^Soup(?!s)/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong");
    expect(api.reportNetworkFailure).not.toHaveBeenCalled();
    expect(api.enqueue).not.toHaveBeenCalled();
  });

  it("says why when the queue is full", async () => {
    const api = offlineApi({
      enqueue: vi.fn(async () => ({
        ok: false as const,
        message: "Too many unsent changes; reconnect to continue",
      })),
    });
    setup(detail([]), api);
    fireEvent.click(screen.getByRole("button", { name: /^Soup(?!s)/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Too many unsent changes");
  });

  it("is unchanged where the queue is not available (no provider)", async () => {
    m.addLine.mockResolvedValue({ ok: true, data: makeLine() });
    render(<OrderScreen slug="bistro" initial={detail([])} role="waiter" mapHref="/pos" />);
    fireEvent.click(screen.getByRole("button", { name: /^Soup(?!s)/ }));
    await waitFor(() => expect(m.addLine).toHaveBeenCalled());
  });
});
