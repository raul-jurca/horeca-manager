// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DescriptionList } from "./DescriptionList";

afterEach(cleanup);

const items = [
  { key: "name", term: "Name", details: "Bistro" },
  { term: "Seats", details: <b>40</b> },
];

describe("DescriptionList", () => {
  it("renders a dl with a dt and a dd per pair", () => {
    const { container } = render(<DescriptionList items={items} />);
    const dl = container.querySelector("dl");
    expect(dl).not.toBeNull();
    expect(dl?.querySelectorAll("dt")).toHaveLength(2);
    expect(dl?.querySelectorAll("dd")).toHaveLength(2);
    const terms = screen.getAllByRole("term").map((t) => t.textContent);
    expect(terms).toEqual(["Name", "Seats"]);
    const defs = screen.getAllByRole("definition");
    expect(within(defs[1]!).getByText("40")).toBeTruthy();
  });

  it("wraps each pair in a div, as HTML allows", () => {
    const { container } = render(<DescriptionList items={items} layout="inline" dense />);
    expect(container.querySelectorAll("dl > div")).toHaveLength(2);
  });

  it("renders nothing inside for no items", () => {
    const { container } = render(<DescriptionList items={[]} />);
    expect(container.querySelectorAll("dt")).toHaveLength(0);
  });
});
