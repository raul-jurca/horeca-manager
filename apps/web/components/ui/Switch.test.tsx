// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Switch } from "./Switch";

afterEach(cleanup);

describe("Switch", () => {
  it("is a labelled switch, off by default", () => {
    render(<Switch id="open" label="Accepting guests" />);
    const sw = screen.getByRole("switch", { name: "Accepting guests" }) as HTMLInputElement;
    expect(sw.checked).toBe(false);
  });

  it("toggles on click, uncontrolled", () => {
    render(<Switch id="open" label="Open" />);
    const sw = screen.getByRole("switch") as HTMLInputElement;
    fireEvent.click(screen.getByText("Open"));
    expect(sw.checked).toBe(true);
  });

  it("calls onChange and respects a controlled value", () => {
    const onChange = vi.fn();
    render(<Switch id="open" label="Open" checked onChange={onChange} />);
    const sw = screen.getByRole("switch") as HTMLInputElement;
    expect(sw.checked).toBe(true);
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("carries visible On and Off words, customisable", () => {
    const { unmount } = render(<Switch id="a" label="A" />);
    expect(screen.getByText("On")).toBeTruthy();
    expect(screen.getByText("Off")).toBeTruthy();
    unmount();
    render(<Switch id="b" label="B" onText="Da" offText="Nu" />);
    expect(screen.getByText("Da")).toBeTruthy();
    expect(screen.getByText("Nu")).toBeTruthy();
  });

  it("can be disabled", () => {
    render(<Switch id="a" label="A" disabled />);
    expect((screen.getByRole("switch") as HTMLInputElement).disabled).toBe(true);
  });
});
