// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EmptyState } from "./EmptyState";
import { ListIcon } from "./icons";

afterEach(cleanup);

describe("EmptyState", () => {
  it("compact uses less padding", () => {
    const { container } = render(<EmptyState title="Nothing" compact />);
    expect(container.firstElementChild?.className).toContain("py-4");
    expect(container.firstElementChild?.className).not.toContain("py-10");
  });

  it("renders a heading, text and action", () => {
    render(
      <EmptyState
        icon={<ListIcon size={32} />}
        title="No orders yet"
        text="Orders show here."
        action={<button>New order</button>}
      />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "No orders yet" })).toBeTruthy();
    expect(screen.getByText("Orders show here.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New order" })).toBeTruthy();
  });

  it("hides the decorative icon from assistive tech", () => {
    const { container } = render(<EmptyState icon={<ListIcon />} title="T" />);
    expect(container.querySelector("span[aria-hidden='true'] svg")).not.toBeNull();
  });

  it("fits the page outline with `as`", () => {
    render(<EmptyState title="T" as="h3" />);
    expect(screen.getByRole("heading", { level: 3 })).toBeTruthy();
  });

  it("works with only a title", () => {
    const { container } = render(<EmptyState title="Nothing" />);
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.getByText("Nothing")).toBeTruthy();
  });
});
