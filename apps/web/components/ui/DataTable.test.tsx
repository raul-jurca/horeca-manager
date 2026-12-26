// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DataTable, type DataTableColumn } from "./DataTable";

afterEach(cleanup);

type Row = { id: string; name: string; seats: number };
const rows: Row[] = [
  { id: "1", name: "Bistro", seats: 40 },
  { id: "2", name: "Bar", seats: 12 },
];
const columns: DataTableColumn<Row>[] = [
  { key: "name", header: "Name", cell: (r) => r.name },
  { key: "seats", header: "Seats", align: "end", width: "6rem", cell: (r) => r.seats },
  { key: "id", header: "Id", hideBelow: "md", cell: (r) => r.id },
  {
    key: "actions",
    header: "Actions",
    headerHidden: true,
    cell: (r) => <a href="#x">Open {r.name}</a>,
  },
];

function setup(extra: Partial<React.ComponentProps<typeof DataTable<Row>>> = {}) {
  return render(
    <DataTable
      columns={columns}
      rows={rows}
      getRowKey={(r) => r.id}
      caption="Restaurants"
      {...extra}
    />,
  );
}

describe("DataTable", () => {
  it("positions its scroll region, so absolute sr-only header text cannot widen the page (#229)", () => {
    setup();
    const region = screen.getByRole("region", { name: "Restaurants" });
    expect(region.className).toMatch(/\boverflow-x-auto\b/);
    expect(region.className).toMatch(/\brelative\b/);
  });

  it("puts the row test id on each body row", () => {
    setup({ getRowTestId: (r) => `row-${r.id}` });
    expect(screen.getByTestId("row-2").textContent).toContain("Bar");
    expect(screen.queryAllByTestId(/^row-/)).toHaveLength(2);
  });

  it("is a named table with column headers and row headers", () => {
    setup();
    const table = screen.getByRole("table", { name: "Restaurants" });
    expect(within(table).getAllByRole("columnheader")).toHaveLength(4);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByRole("rowheader", { name: "Bistro" })).toBeTruthy();
    expect(within(table).getByRole("cell", { name: "40" })).toBeTruthy();
  });

  it("renders every row from the cell functions", () => {
    setup();
    expect(screen.getByRole("link", { name: "Open Bar" })).toBeTruthy();
  });

  it("hides the caption visually when asked, but keeps it", () => {
    setup({ captionHidden: true });
    expect(screen.getByText("Restaurants", { selector: "caption" }).className).toContain("sr-only");
  });

  it("keeps a hidden header for screen readers", () => {
    setup();
    expect(screen.getByRole("columnheader", { name: "Actions" })).toBeTruthy();
    expect(screen.getByText("Actions").className).toContain("sr-only");
  });

  it("applies alignment, width and the responsive hide classes", () => {
    setup();
    const seats = screen.getByRole("columnheader", { name: "Seats" });
    expect(seats.className).toContain("text-end");
    expect(seats.style.width).toBe("6rem");
    expect(screen.getByRole("columnheader", { name: "Id" }).className).toContain("md:table-cell");
  });

  it("scrolls on small screens in a focusable, named region with a sticky first column", () => {
    setup();
    const region = screen.getByRole("region", { name: "Restaurants" });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.className).toContain("overflow-x-auto");
    expect(screen.getByRole("rowheader", { name: "Bistro" }).className).toContain("sticky");
  });

  it("shows `empty` instead of the table when there are no rows", () => {
    setup({ rows: [], empty: <p>Nothing here</p> });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("Nothing here")).toBeTruthy();
  });

  it("renders an empty table when there is no `empty` content", () => {
    setup({ rows: [] });
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("uses tighter padding when dense", () => {
    setup({ dense: true });
    expect(screen.getByRole("rowheader", { name: "Bistro" }).className).toContain("py-2");
  });
});
