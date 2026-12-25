// @vitest-environment jsdom
import type { TenantRole } from "@repo/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FORMAT, makeLine, makeOrder } from "./fixtures";
import { OrderPanel, type OrderPanelHandlers } from "./OrderPanel";

function setup(role: TenantRole, lines = [makeLine()], order = makeOrder(), busy = false) {
  const handlers: OrderPanelHandlers = {
    onQuantity: vi.fn(),
    onNote: vi.fn(),
    onRemove: vi.fn(),
    onServed: vi.fn(),
    onVoid: vi.fn(),
    onSend: vi.fn(),
    onToggleBill: vi.fn(),
    onCancel: vi.fn(),
    onGuests: vi.fn(),
  };
  render(
    <OrderPanel
      order={order}
      lines={lines}
      format={FORMAT}
      role={role}
      busy={busy}
      handlers={handlers}
      billHref="/pos/tables/tb/bill"
    />,
  );
  return handlers;
}

const send = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;

describe("OrderPanel", () => {
  it("shows Sending… on the Send button while the send is in flight, and keeps it disabled", () => {
    render(
      <OrderPanel
        order={makeOrder()}
        lines={[makeLine()]}
        format={FORMAT}
        role="waiter"
        busy
        sending
        handlers={{
          onQuantity: vi.fn(),
          onNote: vi.fn(),
          onRemove: vi.fn(),
          onServed: vi.fn(),
          onVoid: vi.fn(),
          onSend: vi.fn(),
          onToggleBill: vi.fn(),
          onCancel: vi.fn(),
          onGuests: vi.fn(),
        }}
      />,
    );
    const button = screen.getByRole("button", { name: "Sending…" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("links to the bill for every role, host included", () => {
    setup("host");
    expect(screen.getByRole("link", { name: "Bill" }).getAttribute("href")).toBe(
      "/pos/tables/tb/bill",
    );
  });

  it("enables Send with drafts and calls onSend", () => {
    const h = setup("waiter");
    expect(send().disabled).toBe(false);
    fireEvent.click(send());
    expect(h.onSend).toHaveBeenCalled();
  });

  it("disables Send with no drafts", () => {
    setup("waiter", [makeLine({ status: "sent" })]);
    expect(send().disabled).toBe(true);
  });

  it("disables Send while a write is in flight", () => {
    setup("waiter", [makeLine()], makeOrder(), true);
    expect(send().disabled).toBe(true);
  });

  it("offers Cancel order only while no line was sent", () => {
    setup("waiter", [makeLine()]);
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeTruthy();
  });

  it("hides Cancel order once a line was sent", () => {
    setup("waiter", [makeLine({ status: "sent" })]);
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
  });

  it("switches the bill button to an undo when the bill was requested", () => {
    const h = setup("waiter", [], makeOrder({ bill_requested_at: "2026-12-24T11:00:00Z" }));
    expect(screen.getByText("Bill requested", { selector: "span" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo bill request" }));
    expect(h.onToggleBill).toHaveBeenCalled();
  });

  it("shows Void to a manager on a sent line and not to a waiter", () => {
    const lines = [makeLine({ status: "sent" })];
    setup("manager", lines);
    expect(screen.getByRole("button", { name: "Void" })).toBeTruthy();
  });

  it("does not show Void to a waiter", () => {
    setup("waiter", [makeLine({ status: "sent" })]);
    expect(screen.queryByRole("button", { name: "Void" })).toBeNull();
  });

  it("is read-only for a host: lines visible, no write controls, an explanation", () => {
    setup("host", [makeLine({ status: "sent" }), makeLine({ id: "x", status: "draft" })]);
    expect(screen.getByText(/View only/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows an empty state with no lines", () => {
    setup("waiter", []);
    expect(screen.getByText(/No items yet/)).toBeTruthy();
  });
});
