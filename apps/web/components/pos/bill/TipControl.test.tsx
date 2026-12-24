// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { FORMAT } from "../fixtures";
import { NO_TIP, TipControl, type TipState } from "./TipControl";

function Harness({ amount = 18600 }: { amount?: number }) {
  const [tip, setTip] = useState<TipState>(NO_TIP);
  return <TipControl value={tip} onChange={setTip} amountMinor={amount} format={FORMAT} />;
}

const choice = (name: string) => screen.getByRole("button", { name });

describe("TipControl", () => {
  it("offers None, 5%, 10% and Custom, with None selected", () => {
    render(<Harness />);
    for (const n of ["None", "5%", "10%", "Custom"]) expect(choice(n)).toBeTruthy();
    expect(choice("None").getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the percentage tip next to the amount", () => {
    render(<Harness />);
    fireEvent.click(choice("10%"));
    expect(screen.getByText(/Tip 18,60/)).toBeTruthy();
  });

  it("accepts a custom tip and shows it", () => {
    render(<Harness />);
    fireEvent.click(choice("Custom"));
    fireEvent.change(screen.getByLabelText("Custom"), { target: { value: "14,00" } });
    expect(screen.getByText(/Tip 14,00/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses a negative, unreadable or too high custom tip with a message", () => {
    render(<Harness />);
    fireEvent.click(choice("Custom"));
    const input = screen.getByLabelText("Custom");
    fireEvent.change(input, { target: { value: "-3" } });
    expect(screen.getByRole("alert").textContent).toMatch(/Enter a tip as an amount/);
    fireEvent.change(input, { target: { value: "abc" } });
    expect(screen.getByRole("alert").textContent).toMatch(/Enter a tip as an amount/);
    fireEvent.change(input, { target: { value: "10.000,01" } });
    expect(screen.getByRole("alert").textContent).toMatch(/cannot be more than/);
  });

  it("recomputes a percentage when the amount changes and keeps Custom as typed", () => {
    const { rerender } = render(
      <TipControl
        value={{ choice: "ten", custom: "" }}
        onChange={() => {}}
        amountMinor={10000}
        format={FORMAT}
      />,
    );
    expect(screen.getByText(/Tip 10,00/)).toBeTruthy();
    rerender(
      <TipControl
        value={{ choice: "ten", custom: "" }}
        onChange={() => {}}
        amountMinor={5000}
        format={FORMAT}
      />,
    );
    expect(screen.getByText(/Tip 5,00/)).toBeTruthy();
    rerender(
      <TipControl
        value={{ choice: "custom", custom: "6" }}
        onChange={() => {}}
        amountMinor={5000}
        format={FORMAT}
      />,
    );
    rerender(
      <TipControl
        value={{ choice: "custom", custom: "6" }}
        onChange={() => {}}
        amountMinor={9000}
        format={FORMAT}
      />,
    );
    expect(screen.getByText(/Tip 6,00/)).toBeTruthy();
  });
});
