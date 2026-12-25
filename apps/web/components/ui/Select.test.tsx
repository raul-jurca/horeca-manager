// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Select } from "./Select";

afterEach(cleanup);

const options = (
  <>
    <option value="a">Alpha</option>
    <option value="b">Beta</option>
  </>
);

describe("Select", () => {
  it("links the label to a native select", () => {
    render(
      <Select id="role" label="Role">
        {options}
      </Select>,
    );
    expect(screen.getByLabelText("Role").tagName).toBe("SELECT");
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });

  it("wires error and hint, plus an extra describedby", () => {
    render(
      <Select id="role" label="Role" error="Pick one" hint="Who they are" aria-describedby="more">
        {options}
      </Select>,
    );
    const select = screen.getByLabelText("Role");
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect((select.getAttribute("aria-describedby") ?? "").split(" ")).toEqual([
      "role-error",
      "role-hint",
      "more",
    ]);
    expect(screen.getByRole("alert").textContent).toContain("Pick one");
    expect(screen.getByText("Who they are")).toBeTruthy();
  });

  it("has no aria-invalid or describedby when clean", () => {
    render(
      <Select id="r" label="R">
        {options}
      </Select>,
    );
    const select = screen.getByLabelText("R");
    expect(select.hasAttribute("aria-invalid")).toBe(false);
    expect(select.hasAttribute("aria-describedby")).toBe(false);
  });

  it("works uncontrolled", () => {
    render(
      <Select id="r" label="R" defaultValue="b">
        {options}
      </Select>,
    );
    const select = screen.getByLabelText("R") as HTMLSelectElement;
    expect(select.value).toBe("b");
    fireEvent.change(select, { target: { value: "a" } });
    expect(select.value).toBe("a");
  });

  it("works controlled", () => {
    const onChange = vi.fn();
    render(
      <Select id="r" label="R" value="a" onChange={onChange}>
        {options}
      </Select>,
    );
    fireEvent.change(screen.getByLabelText("R"), { target: { value: "b" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText("R") as HTMLSelectElement).value).toBe("a");
  });
});
