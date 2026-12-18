// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Button, buttonClasses } from "./Button";

describe("Button", () => {
  it("renders a button with type=button by default", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" }).getAttribute("type")).toBe("button");
  });

  it("applies variant classes", () => {
    render(<Button variant="dark">Go</Button>);
    expect(screen.getByRole("button").className).toContain("bg-ink");
  });

  it("every size keeps a 44px minimum touch target", () => {
    for (const size of ["sm", "md", "lg", "block", "icon"] as const) {
      const c = buttonClasses({ size });
      expect(c).toMatch(/min-h-(11|12|14|\[58px\])|size-11/);
    }
  });

  it("is disabled and not clickable when disabled", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Nope
      </Button>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("loading disables the button and sets aria-busy", () => {
    render(<Button loading>Sending</Button>);
    const b = screen.getByRole("button") as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.getAttribute("aria-busy")).toBe("true");
  });
});
