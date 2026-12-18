// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge, StatusPill, type Status } from "./Badge";

describe("Badge", () => {
  it("renders children with tone classes", () => {
    render(<Badge tone="success">OK</Badge>);
    expect(screen.getByText("OK").className).toContain("bg-success-soft");
  });
});

describe("StatusPill", () => {
  const all: Status[] = [
    "free",
    "seated",
    "reserved",
    "bill",
    "attention",
    "new",
    "preparing",
    "ready",
    "served",
    "cancelled",
  ];

  it.each(all)("%s shows a text label and an icon (not colour alone)", (status) => {
    const { container } = render(<StatusPill status={status} />);
    expect(container.textContent?.trim().length).toBeGreaterThan(0);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("accepts a custom label", () => {
    render(<StatusPill status="reserved" label="Reserved 20:30" />);
    expect(screen.getByText("Reserved 20:30")).toBeTruthy();
  });
});
