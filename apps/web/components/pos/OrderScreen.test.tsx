// @vitest-environment jsdom
import type { OrderLine, TenantRole } from "@repo/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PosOrderDetail } from "@/lib/pos/types";
import { FORMAT, makeLine, makeOrder } from "./fixtures";

const m = vi.hoisted(() => ({
  editLine: vi.fn(),
  sendOrder: vi.fn(),
  getOrderDetailAction: vi.fn(),
}));
vi.mock("@/app/r/[tenant]/pos/actions", () => ({
  addLine: vi.fn(),
  cancelOrder: vi.fn(),
  editLine: m.editLine,
  getOrderDetailAction: m.getOrderDetailAction,
  openOrder: vi.fn(),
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

function detail(lines: OrderLine[], version = 3, order = makeOrder({ version })): PosOrderDetail {
  return {
    tenantId: "t",
    format: FORMAT,
    serverTime: "2026-12-24T10:00:00.000Z",
    table: { id: "tb", label: "S1", seats: 4, area_id: "a" },
    order,
    openerName: order ? "Andrei P." : null,
    lines,
    menu,
  };
}

function setup(initial: PosOrderDetail, role: TenantRole = "waiter") {
  return render(<OrderScreen slug="bistro" initial={initial} role={role} mapHref="/pos" />);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("OrderScreen", () => {
  it("applies two quick quantity taps one after the other, each from the latest line", async () => {
    let qty = 1;
    m.editLine.mockImplementation(async (_s: string, input: { quantity: number }) => {
      qty = input.quantity;
      return { ok: true, data: makeLine({ quantity: qty }) };
    });
    m.getOrderDetailAction.mockImplementation(async () => ({
      ok: true,
      data: detail([makeLine({ quantity: qty })]),
    }));
    setup(detail([makeLine({ quantity: 1 })]));
    const plus = screen.getByRole("button", { name: /Increase quantity/ });
    fireEvent.click(plus);
    fireEvent.click(plus);
    await waitFor(() => expect(m.editLine).toHaveBeenCalledTimes(2));
    expect(m.editLine.mock.calls.map((c) => c[1].quantity)).toEqual([2, 3]);
  });

  it("sends with the order's current version", async () => {
    m.sendOrder.mockResolvedValue({ ok: true, data: makeOrder() });
    m.getOrderDetailAction.mockResolvedValue({ ok: true, data: detail([]) });
    setup(detail([makeLine()], 7));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(m.sendOrder).toHaveBeenCalled());
    expect(m.sendOrder).toHaveBeenCalledWith("bistro", {
      order_id: makeOrder().id,
      expected_version: 7,
    });
  });

  it("shows the message and reloads on stale_version", async () => {
    m.sendOrder.mockResolvedValue({
      ok: false,
      error: { code: "stale_version", message: "This order changed, refreshed." },
    });
    m.getOrderDetailAction.mockResolvedValue({ ok: true, data: detail([makeLine()], 8) });
    setup(detail([makeLine()], 7));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "This order changed, refreshed.",
    );
    expect(m.getOrderDetailAction).toHaveBeenCalled();
  });

  it("gives a host no write controls", () => {
    setup(detail([makeLine({ status: "sent" })]), "host");
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.getByText(/View only/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Soup(?!s)/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("shows the order number and the opener's short name", () => {
    setup(detail([makeLine()]));
    expect(screen.getByTestId("order-byline").textContent).toBe("#58 · opened by Andrei P.");
  });

  it("shows no byline on a free table", () => {
    setup(detail([], 1, null as never));
    expect(screen.queryByTestId("order-byline")).toBeNull();
  });

  it("offers a guest count form on a free table", () => {
    setup(detail([], 1, null as never));
    expect((screen.getByLabelText("Guests") as HTMLInputElement).value).toBe("4");
    expect(screen.getByRole("button", { name: "Open order" })).toBeTruthy();
  });
});
