// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checkbox, CheckboxGroup } from "./Checkbox";

afterEach(cleanup);

describe("Checkbox", () => {
  it("is a labelled checkbox that toggles with a click on the label", () => {
    const onChange = vi.fn();
    render(<Checkbox id="vegan" label="Vegan" onChange={onChange} />);
    const box = screen.getByRole("checkbox", { name: "Vegan" }) as HTMLInputElement;
    fireEvent.click(screen.getByText("Vegan"));
    expect(box.checked).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("wires hint and error", () => {
    render(<Checkbox id="t" label="Terms" hint="Read them" error="Required" />);
    const box = screen.getByRole("checkbox", { name: "Terms" });
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect((box.getAttribute("aria-describedby") ?? "").split(" ")).toEqual(["t-error", "t-hint"]);
    expect(screen.getByRole("alert").textContent).toContain("Required");
  });

  it("can be disabled", () => {
    render(<Checkbox id="d" label="D" disabled />);
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("CheckboxGroup", () => {
  it("is a group named by its legend, describing the whole set", () => {
    render(
      <CheckboxGroup legend="Allergens" id="all" hint="Pick any" error="Pick at least one">
        <Checkbox id="a" label="Nuts" />
        <Checkbox id="b" label="Milk" />
      </CheckboxGroup>,
    );
    const group = screen.getByRole("group", { name: "Allergens" });
    expect((group.getAttribute("aria-describedby") ?? "").split(" ")).toEqual([
      "all-error",
      "all-hint",
    ]);
    expect(within(group).getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.getByRole("alert").textContent).toContain("Pick at least one");
  });

  it("has no describedby without hint or error", () => {
    render(
      <CheckboxGroup legend="G" id="g">
        <Checkbox id="a" label="A" />
      </CheckboxGroup>,
    );
    expect(screen.getByRole("group").hasAttribute("aria-describedby")).toBe(false);
  });
});
