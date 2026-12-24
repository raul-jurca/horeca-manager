// @vitest-environment jsdom
import type { OrderLine, TenantRole } from "@repo/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FORMAT, makeLine } from "./fixtures";
import { OrderLineRow, type OrderLineHandlers } from "./OrderLineRow";

function setup(line: OrderLine, role: TenantRole, orderOpen = true) {
  const handlers: OrderLineHandlers = {
    onQuantity: vi.fn(),
    onNote: vi.fn(),
    onRemove: vi.fn(),
    onServed: vi.fn(),
    onVoid: vi.fn(),
  };
  render(
    <ul>
      <OrderLineRow
        line={line}
        format={FORMAT}
        role={role}
        orderOpen={orderOpen}
        handlers={handlers}
      />
    </ul>,
  );
  return handlers;
}

const names = () =>
  screen.queryAllByRole("button").map((b) => b.textContent || b.getAttribute("aria-label"));

describe("OrderLineRow", () => {
  it.each([
    ["draft", "Draft"],
    ["sent", "Sent"],
    ["preparing", "Preparing"],
    ["ready", "Ready"],
    ["served", "Served"],
    ["voided", "Voided"],
  ] as const)("shows the %s status as text", (status, label) => {
    setup(makeLine({ status, void_reason: status === "voided" ? "Wrong dish" : null }), "waiter");
    expect(screen.getByText(label, { selector: "span" })).toBeTruthy();
  });

  it("lets a waiter edit a draft: stepper, note, remove", () => {
    const h = setup(makeLine({ status: "draft", quantity: 2 }), "waiter");
    fireEvent.click(screen.getByRole("button", { name: /Increase quantity/ }));
    expect(h.onQuantity).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2 }), 1);
    fireEvent.click(screen.getByRole("button", { name: /Decrease quantity/ }));
    expect(h.onQuantity).toHaveBeenCalledWith(expect.anything(), -1);
    const note = screen.getByLabelText("Note for Ciorbă de burtă") as HTMLInputElement;
    expect(note.maxLength).toBe(140);
    fireEvent.change(note, { target: { value: "  no onions " } });
    fireEvent.blur(note);
    expect(h.onNote).toHaveBeenCalledWith(expect.anything(), "no onions");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(h.onRemove).toHaveBeenCalled();
  });

  it("disables the minus button at quantity 1", () => {
    setup(makeLine({ status: "draft", quantity: 1 }), "waiter");
    expect(
      (screen.getByRole("button", { name: /Decrease quantity/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("offers Served but not Void to a waiter on a sent line", () => {
    setup(makeLine({ status: "sent" }), "waiter");
    expect(names()).toEqual(["Served"]);
  });

  it.each(["manager", "owner"] as const)("offers Served and Void to a %s", (role) => {
    const h = setup(makeLine({ status: "ready" }), role);
    expect(names()).toEqual(["Served", "Void"]);
    fireEvent.click(screen.getByRole("button", { name: "Void" }));
    expect(h.onVoid).toHaveBeenCalled();
  });

  it("offers nothing to a host", () => {
    setup(makeLine({ status: "draft" }), "host");
    expect(names()).toEqual([]);
    expect(screen.queryByLabelText(/Note for/)).toBeNull();
    expect(screen.getByText("Draft")).toBeTruthy();
  });

  it("offers nothing on a served line", () => {
    setup(makeLine({ status: "served" }), "manager");
    expect(names()).toEqual([]);
  });

  it("offers nothing when the order is not open", () => {
    setup(makeLine({ status: "sent" }), "manager", false);
    expect(names()).toEqual([]);
  });

  it("strikes a voided line through and shows the reason, with no actions", () => {
    setup(makeLine({ status: "voided", void_reason: "Guest left" }), "manager");
    expect(screen.getByText(/Ciorbă de burtă/).className).toContain("line-through");
    expect(screen.getByText("Voided")).toBeTruthy();
    expect(screen.getByText("Reason: Guest left")).toBeTruthy();
    expect(names()).toEqual([]);
  });

  it("shows the note of a sent line as text", () => {
    setup(makeLine({ status: "sent", note: "no onions" }), "waiter");
    expect(screen.getByText("Note: no onions")).toBeTruthy();
  });
});
