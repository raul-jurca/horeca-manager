// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FORMAT } from "../fixtures";
import { PaymentForm } from "./PaymentForm";

function setup(amount = 18600, busy = false) {
  const onPay = vi.fn();
  render(<PaymentForm amountMinor={amount} format={FORMAT} busy={busy} onPay={onPay} />);
  return onPay;
}
const pay = () => screen.getByRole("button", { name: /^Pay / }) as HTMLButtonElement;

describe("PaymentForm", () => {
  it("shows the pending label on the button while this payment is in flight", () => {
    render(<PaymentForm amountMinor={18600} format={FORMAT} busy paying onPay={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Paying…" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("is disabled but keeps its label when another write is in flight", () => {
    setup(18600, true);
    expect(pay().disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Paying…" })).toBeNull();
  });

  it("shows the amount plus the tip on the button and sends the method and tip", () => {
    const onPay = setup();
    expect(pay().textContent).toContain("186,00");
    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("Custom"), { target: { value: "14,00" } });
    expect(pay().textContent).toContain("200,00");
    fireEvent.click(pay());
    expect(onPay).toHaveBeenCalledWith({ method: "card", tipMinor: 1400 });
  });

  it("blocks paying while the custom tip is invalid", () => {
    const onPay = setup();
    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("Custom"), { target: { value: "x" } });
    expect(pay().disabled).toBe(true);
    fireEvent.submit(pay().closest("form")!);
    expect(onPay).not.toHaveBeenCalled();
  });

  it("shows no cash field for card or other", () => {
    setup();
    expect(screen.queryByLabelText("Cash received")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    expect(screen.queryByLabelText("Cash received")).toBeNull();
  });

  it("shows the change for cash: received minus amount and tip", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Cash" }));
    fireEvent.click(screen.getByRole("button", { name: "10%" }));
    fireEvent.change(screen.getByLabelText("Cash received"), { target: { value: "250" } });
    // 186,00 + 18,60 = 204,60 ; 250,00 - 204,60 = 45,40
    expect(screen.getByRole("status").textContent).toMatch(/^Change 45,40\s+lei$/);
    expect(pay().disabled).toBe(false);
  });

  it("refuses cash received below amount plus tip, but only for cash", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Cash" }));
    fireEvent.click(screen.getByRole("button", { name: "10%" }));
    fireEvent.change(screen.getByLabelText("Cash received"), { target: { value: "200" } });
    expect(screen.getByRole("alert").textContent).toMatch(/less than the amount and the tip/);
    expect(pay().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Card" }));
    expect(pay().disabled).toBe(false);
  });
});
