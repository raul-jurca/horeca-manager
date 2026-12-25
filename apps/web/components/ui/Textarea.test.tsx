// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Textarea } from "./Textarea";

afterEach(cleanup);

describe("Textarea", () => {
  it("links the label to a textarea", () => {
    render(<Textarea id="note" label="Note" />);
    expect(screen.getByLabelText("Note").tagName).toBe("TEXTAREA");
  });

  it("wires error, hint and counter", () => {
    render(
      <Textarea id="note" label="Note" error="Too long" hint="Short" counter maxLength={10} />,
    );
    const el = screen.getByLabelText("Note");
    expect(el.getAttribute("aria-invalid")).toBe("true");
    expect((el.getAttribute("aria-describedby") ?? "").split(" ")).toEqual([
      "note-error",
      "note-hint",
      "note-counter",
    ]);
    expect(screen.getByRole("alert").textContent).toContain("Too long");
  });

  it("counts typed characters when uncontrolled", () => {
    render(<Textarea id="n" label="N" counter maxLength={20} defaultValue="abc" />);
    expect(screen.getByText("3 / 20")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("N"), { target: { value: "abcdef" } });
    expect(screen.getByText("6 / 20")).toBeTruthy();
  });

  it("counts the value when controlled", () => {
    render(<Textarea id="n" label="N" counter maxLength={20} value="four" onChange={() => {}} />);
    expect(screen.getByText("4 / 20")).toBeTruthy();
  });

  it("shows no counter without the option or without maxLength", () => {
    const { rerender } = render(<Textarea id="n" label="N" maxLength={5} />);
    expect(screen.queryByText(/\/ 5/)).toBeNull();
    rerender(<Textarea id="n" label="N" counter />);
    expect(screen.queryByText(/\//)).toBeNull();
    expect(screen.getByLabelText("N").hasAttribute("aria-describedby")).toBe(false);
  });
});
