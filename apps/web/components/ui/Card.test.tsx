// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card } from "./Card";

describe("Card", () => {
  it("renders as the requested element", () => {
    render(
      <Card as="section" aria-label="Order">
        Body
      </Card>,
    );
    expect(screen.getByRole("region", { name: "Order" })).toBeTruthy();
  });

  it("uses the 24px panel radius by default and 20px for tickets", () => {
    const { rerender } = render(<Card data-testid="c">x</Card>);
    expect(screen.getByTestId("c").className).toContain("rounded-card");
    rerender(
      <Card variant="ticket" data-testid="c">
        x
      </Card>,
    );
    expect(screen.getByTestId("c").className).toContain("rounded-ticket");
  });
});
