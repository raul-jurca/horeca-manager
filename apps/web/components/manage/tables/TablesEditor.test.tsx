// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Area, DiningTable, MapElement } from "@repo/shared";
import type { TablesEditorData } from "@/lib/manage/tables";

const m = vi.hoisted(() => ({
  refresh: vi.fn(),
  onEvent: null as null | (() => void),
  onSubscribed: null as null | (() => void),
  moveTable: vi.fn(),
  moveElement: vi.fn(),
  upsertTable: vi.fn(),
  upsertElement: vi.fn(),
  deleteTable: vi.fn(),
  deleteElement: vi.fn(),
  moveArea: vi.fn(),
  deleteArea: vi.fn(),
  upsertArea: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock("@/lib/realtime/use-tables-channel", () => ({
  useTablesChannel: (_t: string, onEvent: () => void, opts: { onSubscribed?: () => void }) => {
    m.onEvent = onEvent;
    m.onSubscribed = opts.onSubscribed ?? null;
    return "SUBSCRIBED";
  },
}));
vi.mock("@/app/r/[tenant]/manage/tables/actions", () => ({
  moveTableAction: m.moveTable,
  moveMapElementAction: m.moveElement,
  upsertTableAction: m.upsertTable,
  upsertMapElementAction: m.upsertElement,
  deleteTableAction: m.deleteTable,
  deleteMapElementAction: m.deleteElement,
  moveAreaAction: m.moveArea,
  deleteAreaAction: m.deleteArea,
  upsertAreaAction: m.upsertArea,
}));

import { TablesEditor } from "./TablesEditor";

const T = "00000000-0000-4000-8000-0000000000";
const id = (n: number) => `${T}${String(n).padStart(2, "0")}`;
const stamp = "2027-01-10T10:00:00.000000+00:00";

const area = (n: number, name: string, w = 12, h = 8): Area => ({
  id: id(n),
  tenant_id: id(99),
  name,
  sort_order: n,
  grid_width: w,
  grid_height: h,
  created_at: stamp,
  updated_at: stamp,
});
const table = (
  n: number,
  label: string,
  x: number,
  y: number,
  seats = 2,
  areaN = 1,
): DiningTable => ({
  id: id(n),
  tenant_id: id(99),
  area_id: id(areaN),
  label,
  seats,
  pos_x: x,
  pos_y: y,
  shape: "square",
  width: 2,
  height: 2,
  archived_at: null,
  created_at: stamp,
  updated_at: stamp,
});
const bar: MapElement = {
  id: id(50),
  tenant_id: id(99),
  area_id: id(1),
  kind: "bar",
  pos_x: 0,
  pos_y: 6,
  width: 4,
  height: 1,
  label: "Main bar",
  created_at: stamp,
  updated_at: stamp,
};

function data(over: Partial<TablesEditorData> = {}): TablesEditorData {
  return {
    tenant: { id: id(99), slug: "bistro" },
    viewerRole: "manager",
    areas: [
      {
        ...area(1, "Salon"),
        tables: [table(11, "T1", 0, 0), table(14, "T4", 4, 0, 4)],
        map_elements: [bar],
      },
      { ...area(2, "Terrace", 6, 6), tables: [], map_elements: [] },
    ],
    counts: {
      areas: 2,
      tables: 2,
      plan: { maxAreas: 5 },
      caps: { areas: 20, tables: 100, mapElementsPerArea: 100 },
    },
    ...over,
  };
}

const POS = "/r/bistro/pos/tables";
const mountEditor = (d = data()) => render(<TablesEditor data={d} posTablesHref={POS} />);
/** An item on the canvas (the text list below it repeats the names). */
const item = (re: RegExp) =>
  within(screen.getByTestId("editor-canvas")).getByRole("button", { name: re });
const p = (x: number, y: number) => ({
  clientX: x,
  clientY: y,
  pointerId: 1,
  pointerType: "touch",
  button: 0,
});
/** jsdom has no layout: the canvas unit is the default width (800 - 8) / 12 cells = 66 px. */
const UNIT = 66;

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  m.onEvent = null;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Object.values(m).forEach((f) => typeof f === "function" && "mockReset" in f && f.mockReset());
});

/** The moved row a writer would answer. */
const moved = (t: DiningTable, x: number, y: number): DiningTable => ({
  ...t,
  pos_x: x,
  pos_y: y,
  updated_at: "2027-01-10T10:00:05.000000+00:00",
});

describe("TablesEditor: reading", () => {
  it("names every table and map element, and lists them as text too", () => {
    mountEditor();
    expect(item(/^Table T4, 4 seats, square, column 5, row 1$/)).toBeTruthy();
    expect(item(/^Bar Main bar, 4 by 1 cells, column 1, row 7$/)).toBeTruthy();
    const list = screen.getByText(/Everything in this area \(3\)/);
    expect(list).toBeTruthy();
    expect(screen.getByRole("group", { name: "Floor plan of Salon" })).toBeTruthy();
  });

  it("shows counts against the plan and the caps", () => {
    mountEditor();
    expect(screen.getByText("Areas 2 of 5")).toBeTruthy();
    expect(screen.getByText("Tables 2 of 100")).toBeTruthy();
    expect(screen.getByText("Map elements here 1 of 100")).toBeTruthy();
  });

  it("says so when there are no areas", () => {
    mountEditor(data({ areas: [] }));
    expect(screen.getByText(/No areas yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add area" })).toBeTruthy();
  });

  it("selecting marks the item and opens the panel", () => {
    mountEditor();
    fireEvent.click(item(/^Table T4/));
    expect(item(/^Table T4/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "Table T4" })).toBeTruthy();
    expect((screen.getByLabelText(/^Seats/) as HTMLInputElement).value).toBe("4");
  });
});

describe("TablesEditor: dragging", () => {
  it("one drop sends one move with the item's version, snapped to cells", async () => {
    m.moveTable.mockResolvedValue({ ok: true, data: moved(table(14, "T4", 4, 0, 4), 6, 2) });
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerMove(t4, p(300 + UNIT * 2 + 10, 20 + UNIT * 2 - 10));
    fireEvent.pointerMove(t4, p(300 + UNIT * 2 + 12, 20 + UNIT * 2 - 8));
    expect(m.moveTable).not.toHaveBeenCalled();
    fireEvent.pointerUp(t4, p(300 + UNIT * 2 + 12, 20 + UNIT * 2 - 8));
    await waitFor(() => expect(m.moveTable).toHaveBeenCalledTimes(1));
    expect(m.moveTable).toHaveBeenCalledWith("bistro", {
      table_id: id(14),
      version: stamp,
      pos_x: 6,
      pos_y: 2,
    });
    await waitFor(() => expect(item(/^Table T4.*column 7, row 3$/)).toBeTruthy());
  });

  it("a tap is not a drag: it selects and saves nothing", () => {
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerUp(t4, p(302, 21));
    expect(m.moveTable).not.toHaveBeenCalled();
    expect(t4.getAttribute("aria-pressed")).toBe("true");
  });

  it("a drop on the same cell saves nothing", () => {
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerMove(t4, p(320, 20));
    fireEvent.pointerUp(t4, p(320, 20));
    expect(m.moveTable).not.toHaveBeenCalled();
  });

  it("keeps a drop inside the grid", async () => {
    m.moveTable.mockResolvedValue({ ok: true, data: moved(table(14, "T4", 4, 0, 4), 10, 0) });
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerMove(t4, p(300 + UNIT * 20, 20));
    fireEvent.pointerUp(t4, p(300 + UNIT * 20, 20));
    await waitFor(() => expect(m.moveTable).toHaveBeenCalled());
    expect(m.moveTable.mock.calls[0]![1]).toMatchObject({ pos_x: 10, pos_y: 0 });
  });

  it("snaps back with a message when the drop would overlap, without calling the server", () => {
    mountEditor();
    const t4 = item(/^Table T4/);
    // T1 sits at columns 1-2; one cell left of T4 puts it at x=3..4, which is free, two cells overlaps nothing, so
    // drop it on T1 itself.
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerMove(t4, p(300 - UNIT * 4, 20));
    expect(screen.getAllByText("Blocked").length).toBeGreaterThan(0);
    fireEvent.pointerUp(t4, p(300 - UNIT * 4, 20));
    expect(m.moveTable).not.toHaveBeenCalled();
    expect(screen.getByText(/Another item is already there\./)).toBeTruthy();
    expect(item(/^Table T4.*column 5, row 1$/)).toBeTruthy();
  });

  it.each([
    ["bounds", "It does not fit inside the area."],
    ["overlap", "Another item is already there."],
  ])("snaps back when the server answers map_conflict %s", async (detail, text) => {
    m.moveTable.mockResolvedValue({ ok: false, error: "map_conflict", detail });
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerMove(t4, p(300, 20 + UNIT * 3));
    fireEvent.pointerUp(t4, p(300, 20 + UNIT * 3));
    expect(await screen.findByText(new RegExp(text.replace(".", "\\.")))).toBeTruthy();
    expect(item(/^Table T4.*column 5, row 1$/)).toBeTruthy();
    expect(m.refresh).not.toHaveBeenCalled();
  });

  it("on a stale version reloads the area and says so", async () => {
    m.moveTable.mockResolvedValue({ ok: false, error: "stale_version" });
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerMove(t4, p(300, 20 + UNIT * 3));
    fireEvent.pointerUp(t4, p(300, 20 + UNIT * 3));
    expect(
      await screen.findByText(/Someone else changed this table; it was reloaded\./),
    ).toBeTruthy();
    expect(m.refresh).toHaveBeenCalledTimes(1);
    expect(item(/^Table T4.*column 5, row 1$/)).toBeTruthy();
  });

  it("moves a map element with its own action", async () => {
    m.moveElement.mockResolvedValue({
      ok: true,
      data: { ...bar, pos_x: 2, pos_y: 6, updated_at: "2027-01-10T10:00:05.000000+00:00" },
    });
    mountEditor();
    const el = item(/^Bar Main bar/);
    fireEvent.pointerDown(el, p(10, 460));
    fireEvent.pointerMove(el, p(10 + UNIT * 2, 460));
    fireEvent.pointerUp(el, p(10 + UNIT * 2, 460));
    await waitFor(() => expect(m.moveElement).toHaveBeenCalledTimes(1));
    expect(m.moveElement).toHaveBeenCalledWith("bistro", {
      element_id: id(50),
      version: stamp,
      pos_x: 2,
      pos_y: 6,
    });
  });
});

describe("TablesEditor: keyboard", () => {
  beforeEach(() => vi.useFakeTimers());

  it("arrow keys move one cell, a run of presses is one save with the version", async () => {
    m.moveTable.mockResolvedValue({ ok: true, data: moved(table(14, "T4", 4, 0, 4), 6, 1) });
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.click(t4);
    fireEvent.keyDown(t4, { key: "ArrowRight" });
    fireEvent.keyDown(t4, { key: "ArrowRight" });
    fireEvent.keyDown(t4, { key: "ArrowDown" });
    expect(
      screen.getByText(/Table T4, 4 seats, square moved to column 7, row 2\. Saving soon\./),
    ).toBeTruthy();
    expect(m.moveTable).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(m.moveTable).toHaveBeenCalledTimes(1);
    expect(m.moveTable).toHaveBeenCalledWith("bistro", {
      table_id: id(14),
      version: stamp,
      pos_x: 6,
      pos_y: 1,
    });
    expect(screen.getByText(/saved at column 7, row 2\./)).toBeTruthy();
  });

  it("Shift moves five cells", async () => {
    m.moveTable.mockResolvedValue({ ok: true, data: moved(table(14, "T4", 4, 0, 4), 4, 5) });
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.keyDown(t4, { key: "ArrowDown", shiftKey: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(m.moveTable.mock.calls[0]![1]).toMatchObject({ pos_x: 4, pos_y: 5 });
  });

  it("says when an item is at the edge and saves nothing", async () => {
    mountEditor();
    const t1 = item(/^Table T1/);
    fireEvent.keyDown(t1, { key: "ArrowLeft" });
    expect(screen.getByText("Table T1, 2 seats, square is at the edge of the area.")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(m.moveTable).not.toHaveBeenCalled();
  });

  it("ignores other keys", () => {
    mountEditor();
    fireEvent.keyDown(item(/^Table T1/), { key: "a" });
    expect(m.moveTable).not.toHaveBeenCalled();
  });
});

describe("TablesEditor: live refresh", () => {
  it("refreshes at once when nobody is dragging", () => {
    mountEditor();
    act(() => m.onEvent!());
    expect(m.refresh).toHaveBeenCalledTimes(1);
  });

  it("holds the refresh while an item is dragged and runs it after the drop", async () => {
    m.moveTable.mockResolvedValue({ ok: true, data: moved(table(14, "T4", 4, 0, 4), 4, 3) });
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerMove(t4, p(300, 20 + UNIT * 3));
    act(() => m.onEvent!());
    act(() => m.onEvent!());
    expect(m.refresh).not.toHaveBeenCalled();
    fireEvent.pointerUp(t4, p(300, 20 + UNIT * 3));
    await waitFor(() => expect(m.refresh).toHaveBeenCalledTimes(1));
    expect(m.moveTable).toHaveBeenCalledTimes(1);
  });

  it("a cancelled drag releases the held refresh and saves nothing", () => {
    mountEditor();
    const t4 = item(/^Table T4/);
    fireEvent.pointerDown(t4, p(300, 20));
    fireEvent.pointerMove(t4, p(300, 20 + UNIT * 3));
    act(() => m.onEvent!());
    expect(m.refresh).not.toHaveBeenCalled();
    fireEvent.pointerCancel(t4, p(300, 20 + UNIT * 3));
    expect(m.refresh).toHaveBeenCalledTimes(1);
    expect(m.moveTable).not.toHaveBeenCalled();
    expect(item(/^Table T4.*column 5, row 1$/)).toBeTruthy();
  });

  it("does not refresh on the first subscription, but does on a re-subscription", () => {
    mountEditor();
    act(() => m.onSubscribed!());
    expect(m.refresh).not.toHaveBeenCalled();
    act(() => m.onSubscribed!());
    expect(m.refresh).toHaveBeenCalledTimes(1);
  });

  it("takes new server data when the page re-renders with it", () => {
    const { rerender } = mountEditor();
    const next = data();
    next.areas[0]!.tables = [table(11, "T1", 0, 0)];
    rerender(<TablesEditor data={next} posTablesHref={POS} />);
    expect(
      within(screen.getByTestId("editor-canvas")).queryByRole("button", { name: /^Table T4/ }),
    ).toBeNull();
  });
});

describe("TablesEditor: panel", () => {
  it("saves every field with the version it read", async () => {
    m.upsertTable.mockResolvedValue({
      ok: true,
      data: { ...table(14, "T4b", 4, 0, 6), updated_at: "2027-01-10T10:00:06.000000+00:00" },
    });
    mountEditor();
    fireEvent.click(item(/^Table T4/));
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: "T4b" } });
    fireEvent.change(screen.getByLabelText(/^Seats/), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(m.upsertTable).toHaveBeenCalledTimes(1));
    expect(m.upsertTable).toHaveBeenCalledWith("bistro", {
      table_id: id(14),
      version: stamp,
      area_id: id(1),
      label: "T4b",
      seats: 6,
      shape: "square",
      width: 2,
      height: 2,
      pos_x: 4,
      pos_y: 0,
    });
    expect(await screen.findByText(/Saved T4b\./)).toBeTruthy();
    expect(item(/^Table T4b, 6 seats/)).toBeTruthy();
  });

  it("checks the numbers next to the field and does not call the server", () => {
    mountEditor();
    fireEvent.click(item(/^Table T4/));
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: "  " } });
    fireEvent.change(screen.getByLabelText(/^Seats/), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText(/Type a label\./)).toBeTruthy();
    expect(screen.getByText(/Use a whole number from 1 to 99\./)).toBeTruthy();
    expect(m.upsertTable).not.toHaveBeenCalled();
  });

  it("a stool is one cell with one seat; a square keeps equal sides", () => {
    mountEditor();
    fireEvent.click(item(/^Table T4/));
    fireEvent.change(screen.getByLabelText(/^Width/), { target: { value: "3" } });
    expect((screen.getByLabelText(/^Height/) as HTMLInputElement).value).toBe("3");
    fireEvent.change(screen.getByLabelText("Shape"), { target: { value: "stool" } });
    expect((screen.getByLabelText(/^Width/) as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText(/^Seats/) as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText(/^Seats/) as HTMLInputElement).disabled).toBe(true);
  });

  it("refuses lowering seats under a booking with its reason", async () => {
    m.upsertTable.mockResolvedValue({
      ok: false,
      error: "table_in_use",
      holder: { kind: "seats", id: id(77) },
    });
    mountEditor();
    fireEvent.click(item(/^Table T4/));
    fireEvent.change(screen.getByLabelText(/^Seats/), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText(/This table is in use\. A booking needs more seats than that\./),
    ).toBeTruthy();
  });

  it("says the label is taken", async () => {
    m.upsertTable.mockResolvedValue({ ok: false, error: "label_taken" });
    mountEditor();
    fireEvent.click(item(/^Table T4/));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Another table already has this label/)).toBeTruthy();
  });

  it("moves it to another area at the first free place, and follows it there", async () => {
    m.moveTable.mockResolvedValue({
      ok: true,
      data: { ...table(14, "T4", 0, 0, 4, 2), updated_at: "2027-01-10T10:00:06.000000+00:00" },
    });
    mountEditor();
    fireEvent.click(item(/^Table T4/));
    fireEvent.change(screen.getByLabelText("Move to area"), { target: { value: id(2) } });
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    await waitFor(() => expect(m.moveTable).toHaveBeenCalledTimes(1));
    expect(m.moveTable).toHaveBeenCalledWith("bistro", {
      table_id: id(14),
      version: stamp,
      pos_x: 0,
      pos_y: 0,
      area_id: id(2),
    });
    expect(await screen.findByRole("group", { name: "Floor plan of Terrace" })).toBeTruthy();
  });

  it("names the holder when a table in use cannot move", async () => {
    m.moveTable.mockResolvedValue({
      ok: false,
      error: "table_in_use",
      holder: { kind: "queue_seated", id: id(70) },
    });
    mountEditor();
    fireEvent.click(item(/^Table T4/));
    fireEvent.change(screen.getByLabelText("Move to area"), { target: { value: id(2) } });
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    expect(await screen.findByText(/A guest from the queue is seated at it\./)).toBeTruthy();
  });

  it("saves a map element's label and size", async () => {
    m.upsertElement.mockResolvedValue({
      ok: true,
      data: { ...bar, label: "Bar", width: 5, updated_at: "2027-01-10T10:00:06.000000+00:00" },
    });
    mountEditor();
    fireEvent.click(item(/^Bar Main bar/));
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: "Bar" } });
    fireEvent.change(screen.getByLabelText(/^Width/), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(m.upsertElement).toHaveBeenCalled());
    expect(await screen.findByText(/Saved Bar\./)).toBeTruthy();
    expect(m.upsertElement.mock.calls[0]![1]).toMatchObject({
      element_id: id(50),
      version: stamp,
      kind: "bar",
      label: "Bar",
      width: 5,
      height: 1,
    });
  });
});

describe("TablesEditor: deleting", () => {
  const open = () => {
    fireEvent.click(item(/^Table T4/));
    fireEvent.click(screen.getByRole("button", { name: "Delete T4" }));
    return within(screen.getByRole("dialog"));
  };

  it("deleted", async () => {
    m.deleteTable.mockResolvedValue({ ok: true, data: "deleted" });
    mountEditor();
    fireEvent.click(open().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Deleted T4\./)).toBeTruthy();
    expect(m.deleteTable).toHaveBeenCalledWith("bistro", { table_id: id(14) });
    expect(
      within(screen.getByTestId("editor-canvas")).queryByRole("button", { name: /^Table T4/ }),
    ).toBeNull();
    expect(m.refresh).toHaveBeenCalled();
  });

  it("archived says it has history", async () => {
    m.deleteTable.mockResolvedValue({ ok: true, data: "archived" });
    mountEditor();
    fireEvent.click(open().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Archived T4 \(it has history\)\./)).toBeTruthy();
    expect(
      within(screen.getByTestId("editor-canvas")).queryByRole("button", { name: /^Table T4/ }),
    ).toBeNull();
  });

  it.each([
    ["order", "It has an open order."],
    ["booking", "It has a booking that has not ended."],
    ["seated", "A booking is seated at it."],
    ["called", "A called guest from the queue is waiting for it."],
    ["queue_seated", "A guest from the queue is seated at it."],
  ] as const)("in use by %s: names the holder and keeps the table", async (kind, text) => {
    m.deleteTable.mockResolvedValue({
      ok: false,
      error: "table_in_use",
      holder: { kind, id: id(80) },
    });
    mountEditor();
    const dialog = open();
    fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
    expect(await dialog.findByText(new RegExp(text.replace(/\./g, "\\.")))).toBeTruthy();
    expect(item(/^Table T4/)).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("links an open order to the table's POS page", async () => {
    m.deleteTable.mockResolvedValue({
      ok: false,
      error: "table_in_use",
      holder: { kind: "order", id: id(80) },
    });
    mountEditor();
    const dialog = open();
    fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
    const link = await dialog.findByRole("link", { name: "Open the order in the POS" });
    expect(link.getAttribute("href")).toBe(`${POS}/${id(14)}`);
  });

  it("no link for a holder that is not an order", async () => {
    m.deleteTable.mockResolvedValue({
      ok: false,
      error: "table_in_use",
      holder: { kind: "booking", id: id(80) },
    });
    mountEditor();
    const dialog = open();
    fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
    await dialog.findByText(/booking that has not ended/);
    expect(dialog.queryByRole("link")).toBeNull();
  });

  it("deletes a map element", async () => {
    m.deleteElement.mockResolvedValue({ ok: true, data: id(50) });
    mountEditor();
    fireEvent.click(item(/^Bar Main bar/));
    fireEvent.click(screen.getByRole("button", { name: "Delete Main bar" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Deleted Main bar\./)).toBeTruthy();
    expect(m.deleteElement).toHaveBeenCalledWith("bistro", { element_id: id(50) });
  });
});

describe("TablesEditor: adding and limits", () => {
  it("adds a table at the first free place with the next free label", async () => {
    m.upsertTable.mockResolvedValue({
      ok: true,
      data: { ...table(60, "T2", 2, 0), updated_at: stamp },
    });
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add table" }));
    await waitFor(() => expect(m.upsertTable).toHaveBeenCalledTimes(1));
    expect(m.upsertTable).toHaveBeenCalledWith("bistro", {
      table_id: null,
      version: null,
      area_id: id(1),
      label: "T2",
      seats: 2,
      shape: "square",
      width: 2,
      height: 2,
      pos_x: 2,
      pos_y: 0,
    });
    expect(await screen.findByText(/Added table T2\./)).toBeTruthy();
    expect(item(/^Table T2/).getAttribute("aria-pressed")).toBe("true");
  });

  it("adds a bar", async () => {
    m.upsertElement.mockResolvedValue({
      ok: true,
      data: { ...bar, id: id(51), label: null, pos_y: 2 },
    });
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add bar" }));
    await waitFor(() => expect(m.upsertElement).toHaveBeenCalledTimes(1));
    expect(m.upsertElement.mock.calls[0]![1]).toMatchObject({
      element_id: null,
      kind: "bar",
      label: null,
      width: 4,
      height: 1,
    });
  });

  it("says there is no room instead of calling the server", () => {
    const d = data();
    d.areas[1] = {
      ...d.areas[1]!,
      grid_width: 4,
      grid_height: 4,
      tables: [table(61, "A", 0, 0, 2, 2)],
      map_elements: [],
    };
    d.areas[1]!.tables[0] = { ...d.areas[1]!.tables[0]!, width: 4, height: 4 };
    mountEditor(d);
    fireEvent.click(screen.getByRole("button", { name: /^Terrace/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add table" }));
    expect(screen.getByText(/There is no free space for it in this area/)).toBeTruthy();
    expect(m.upsertTable).not.toHaveBeenCalled();
  });

  it("disables Add area at the plan's limit and says why", () => {
    const d = data();
    d.counts.plan.maxAreas = 2;
    mountEditor(d);
    const btn = screen.getByRole("button", { name: "Add area" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText("Your plan allows 2 areas.")).toBeTruthy();
    expect(btn.getAttribute("aria-describedby")).toBe("tables-area-limit");
    expect(screen.getByText("Areas 2 of 2")).toBeTruthy();
  });

  it("disables Add area at the fixed cap, without blaming the plan", () => {
    const d = data();
    d.counts.plan.maxAreas = null;
    d.counts.caps.areas = 2;
    mountEditor(d);
    expect((screen.getByRole("button", { name: "Add area" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("A restaurant can have at most 2 areas.")).toBeTruthy();
  });

  it("disables Add table at the tables cap and the other adds at the elements cap", () => {
    const d = data();
    d.counts.caps.tables = 2;
    d.counts.caps.mapElementsPerArea = 1;
    mountEditor(d);
    expect((screen.getByRole("button", { name: "Add table" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    for (const n of ["Add bar", "Add wall", "Add entrance"])
      expect((screen.getByRole("button", { name: n }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/A restaurant can have at most 2 tables\./)).toBeTruthy();
    expect(screen.getByText(/An area can have at most 1 bars, walls and entrances\./)).toBeTruthy();
  });

  it("shows the plan limit when the server refuses an area", async () => {
    m.upsertArea.mockResolvedValue({ ok: false, error: "max_areas" });
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add area" }));
    const d = within(screen.getByRole("dialog"));
    fireEvent.change(d.getByLabelText(/^Name/), { target: { value: "Roof" } });
    fireEvent.click(d.getByRole("button", { name: "Add area" }));
    expect(await d.findByText(/Your plan allows 5 areas\./)).toBeTruthy();
  });
});

describe("TablesEditor: areas", () => {
  it("creates an area and switches to it", async () => {
    m.upsertArea.mockResolvedValue({ ok: true, data: area(3, "Roof", 10, 6) });
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add area" }));
    const d = within(screen.getByRole("dialog"));
    fireEvent.change(d.getByLabelText(/^Name/), { target: { value: "Roof" } });
    fireEvent.change(d.getByLabelText(/^Width/), { target: { value: "10" } });
    fireEvent.change(d.getByLabelText(/^Height/), { target: { value: "6" } });
    fireEvent.click(d.getByRole("button", { name: "Add area" }));
    await waitFor(() => expect(m.upsertArea).toHaveBeenCalled());
    expect(m.upsertArea).toHaveBeenCalledWith("bistro", {
      area_id: null,
      version: null,
      name: "Roof",
      grid_width: 10,
      grid_height: 6,
    });
    expect(await screen.findByRole("group", { name: "Floor plan of Roof" })).toBeTruthy();
  });

  it("checks the grid size before calling", () => {
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: "Edit area" }));
    const d = within(screen.getByRole("dialog"));
    fireEvent.change(d.getByLabelText(/^Width/), { target: { value: "3" } });
    fireEvent.click(d.getByRole("button", { name: "Save" }));
    expect(d.getByText("Use a whole number from 4 to 200.")).toBeTruthy();
    expect(m.upsertArea).not.toHaveBeenCalled();
  });

  it("edits with the area's version", async () => {
    m.upsertArea.mockResolvedValue({ ok: true, data: { ...area(1, "Main room", 14, 8) } });
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: "Edit area" }));
    const d = within(screen.getByRole("dialog"));
    fireEvent.change(d.getByLabelText(/^Name/), { target: { value: "Main room" } });
    fireEvent.change(d.getByLabelText(/^Width/), { target: { value: "14" } });
    fireEvent.click(d.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(m.upsertArea).toHaveBeenCalled());
    expect(m.upsertArea.mock.calls[0]![1]).toMatchObject({
      area_id: id(1),
      version: stamp,
      name: "Main room",
      grid_width: 14,
    });
    expect(await screen.findByText(/Saved area Main room\./)).toBeTruthy();
  });

  it("refuses to delete a non-empty area and says what is in it", () => {
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: "Delete area" }));
    const d = within(screen.getByRole("dialog"));
    expect(
      d.getByText("Salon still has 2 tables and 1 map element. Move or remove them first."),
    ).toBeTruthy();
    expect((d.getByRole("button", { name: "Delete area" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(m.deleteArea).not.toHaveBeenCalled();
  });

  it("deletes an empty area", async () => {
    m.deleteArea.mockResolvedValue({ ok: true, data: id(2) });
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: /^Terrace/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete area" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete area" }),
    );
    expect(await screen.findByText(/Deleted area Terrace\./)).toBeTruthy();
    expect(m.deleteArea).toHaveBeenCalledWith("bistro", { area_id: id(2) });
  });

  it("when the server says it is not empty after all, the dialog says so", async () => {
    m.deleteArea.mockResolvedValue({ ok: false, error: "area_not_empty", detail: "tables" });
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: /^Terrace/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete area" }));
    const d = within(screen.getByRole("dialog"));
    fireEvent.click(d.getByRole("button", { name: "Delete area" }));
    expect(await d.findByText("Terrace still has tables. Move or remove them first.")).toBeTruthy();
    expect((d.getByRole("button", { name: "Delete area" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("reorders with the buttons: one move with the neighbour's index", async () => {
    m.moveArea.mockResolvedValue({ ok: true, data: [area(2, "Terrace"), area(1, "Salon")] });
    mountEditor();
    fireEvent.click(screen.getByRole("button", { name: "Move area Salon later" }));
    await waitFor(() => expect(m.moveArea).toHaveBeenCalledTimes(1));
    expect(m.moveArea).toHaveBeenCalledWith("bistro", { area_id: id(1), to_index: 1 });
    const tabs = screen.getByRole("group", { name: "Area" });
    await waitFor(() =>
      expect(
        within(tabs).getAllByRole("button", { name: /Terrace|Salon/ })[0]!.textContent,
      ).toMatch(/Terrace/),
    );
  });

  it("reorders by dragging a tab's grip: one move with the final index", async () => {
    m.moveArea.mockResolvedValue({ ok: true, data: [area(2, "Terrace"), area(1, "Salon")] });
    mountEditor();
    const grips = [id(1), id(2)].map((a) =>
      document.querySelector<HTMLElement>(`[data-drag-handle="${a}"]`)!,
    );
    grips.forEach((g, i) => {
      g.parentElement!.getBoundingClientRect = () =>
        ({ left: i * 100, right: i * 100 + 90, top: 0, bottom: 44 }) as DOMRect;
    });
    fireEvent.pointerDown(grips[0]!, p(10, 20));
    fireEvent.pointerMove(grips[0]!, p(150, 20));
    fireEvent.pointerUp(grips[0]!, p(150, 20));
    await waitFor(() => expect(m.moveArea).toHaveBeenCalledTimes(1));
    expect(m.moveArea).toHaveBeenCalledWith("bistro", { area_id: id(1), to_index: 1 });
  });
});
