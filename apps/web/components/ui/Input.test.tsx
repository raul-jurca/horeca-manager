// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FieldError, Input } from "./Input";

describe("Input", () => {
  it("links the label to the input", () => {
    render(<Input id="email" label="Email" />);
    expect(screen.getByLabelText("Email").tagName).toBe("INPUT");
  });

  it("marks invalid and describes the input with the error", () => {
    render(<Input id="email" label="Email" error="Required" hint="Work email" />);
    const input = screen.getByLabelText("Email");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids).toContain("email-error");
    expect(ids).toContain("email-hint");
    expect(screen.getByRole("alert").textContent).toContain("Required");
  });

  it("has no aria-invalid without an error", () => {
    render(<Input id="n" label="Name" />);
    expect(screen.getByLabelText("Name").hasAttribute("aria-invalid")).toBe(false);
  });
});

describe("FieldError", () => {
  it("renders nothing when empty", () => {
    const { container } = render(<FieldError id="x" />);
    expect(container.firstChild).toBeNull();
  });
});
