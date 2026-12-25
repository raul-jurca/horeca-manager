import { describe, expect, it } from "vitest";
import {
  applyShapeRules,
  clampToGrid,
  dragTarget,
  firstFreeSpot,
  keyTarget,
  limitState,
  nextTableLabel,
  placementProblem,
} from "./table-editor";

const grid = { width: 10, height: 8 };
const two = { width: 2, height: 2 };

describe("dragTarget", () => {
  it("snaps the travel to whole cells", () => {
    const t = (x: number, y: number) =>
      dragTarget({ start: { x: 3, y: 3 }, deltaPx: { x, y }, unit: 50, size: two, grid });
    expect(t(0, 0)).toEqual({ x: 3, y: 3 });
    expect(t(24, 24)).toEqual({ x: 3, y: 3 });
    expect(t(26, -26)).toEqual({ x: 4, y: 2 });
    expect(t(120, 160)).toEqual({ x: 5, y: 6 });
  });
  it("stays inside the grid, counting the item's own size", () => {
    expect(
      dragTarget({
        start: { x: 3, y: 3 },
        deltaPx: { x: 9999, y: 9999 },
        unit: 50,
        size: two,
        grid,
      }),
    ).toEqual({ x: 8, y: 6 });
    expect(
      dragTarget({
        start: { x: 3, y: 3 },
        deltaPx: { x: -9999, y: -9999 },
        unit: 50,
        size: two,
        grid,
      }),
    ).toEqual({ x: 0, y: 0 });
  });
  it("clampToGrid never goes below 0 for an item wider than the grid", () => {
    expect(clampToGrid({ x: 5, y: 5 }, { width: 20, height: 20 }, grid)).toEqual({ x: 0, y: 0 });
  });
});

describe("keyTarget", () => {
  it("moves one cell, or five with Shift", () => {
    expect(keyTarget({ x: 3, y: 3 }, "ArrowRight", false, two, grid).cell).toEqual({ x: 4, y: 3 });
    expect(keyTarget({ x: 3, y: 3 }, "ArrowUp", false, two, grid).cell).toEqual({ x: 3, y: 2 });
    expect(keyTarget({ x: 1, y: 1 }, "ArrowDown", true, two, grid).cell).toEqual({ x: 1, y: 6 });
  });
  it("reports the edge and stays put", () => {
    expect(keyTarget({ x: 0, y: 0 }, "ArrowLeft", false, two, grid)).toEqual({
      cell: { x: 0, y: 0 },
      atEdge: true,
    });
    expect(keyTarget({ x: 8, y: 0 }, "ArrowRight", false, two, grid).atEdge).toBe(true);
    expect(keyTarget({ x: 7, y: 0 }, "ArrowRight", true, two, grid).cell).toEqual({ x: 8, y: 0 });
  });
});

describe("placementProblem", () => {
  const other = { x: 4, y: 4, width: 2, height: 2 };
  it("names bounds and overlap, and lets touching edges pass", () => {
    expect(placementProblem({ x: 9, y: 0, ...two }, [], grid)).toBe("bounds");
    expect(placementProblem({ x: -1, y: 0, ...two }, [], grid)).toBe("bounds");
    expect(placementProblem({ x: 5, y: 5, ...two }, [other], grid)).toBe("overlap");
    expect(placementProblem({ x: 2, y: 4, ...two }, [other], grid)).toBeNull();
    expect(placementProblem({ x: 6, y: 4, ...two }, [other], grid)).toBeNull();
  });
});

describe("firstFreeSpot", () => {
  it("scans row by row and returns null when full", () => {
    expect(firstFreeSpot(two, grid, [])).toEqual({ x: 0, y: 0 });
    expect(firstFreeSpot(two, grid, [{ x: 0, y: 0, width: 2, height: 2 }])).toEqual({ x: 2, y: 0 });
    expect(
      firstFreeSpot(two, { width: 2, height: 2 }, [{ x: 0, y: 0, width: 1, height: 1 }]),
    ).toBeNull();
    expect(firstFreeSpot({ width: 11, height: 1 }, grid, [])).toBeNull();
  });
});

describe("nextTableLabel", () => {
  it("takes the first unused number, case-insensitively", () => {
    expect(nextTableLabel([])).toBe("T1");
    expect(nextTableLabel(["T1", "T2", "T4"])).toBe("T3");
    expect(nextTableLabel(["t1"])).toBe("T2");
    expect(nextTableLabel(["Bar 1"])).toBe("T1");
  });
});

describe("applyShapeRules", () => {
  it("makes a stool 1x1 with one seat and a square equal-sided", () => {
    expect(applyShapeRules({ shape: "stool", width: 3, height: 2, seats: 4 }, "shape")).toEqual({
      shape: "stool",
      width: 1,
      height: 1,
      seats: 1,
    });
    expect(
      applyShapeRules({ shape: "square", width: 3, height: 2, seats: 4 }, "width"),
    ).toMatchObject({
      width: 3,
      height: 3,
    });
    expect(
      applyShapeRules({ shape: "square", width: 3, height: 2, seats: 4 }, "height"),
    ).toMatchObject({
      width: 2,
      height: 2,
    });
    expect(
      applyShapeRules({ shape: "rectangle", width: 3, height: 2, seats: 4 }, "width"),
    ).toMatchObject({
      width: 3,
      height: 2,
    });
  });
});

describe("limitState", () => {
  it("uses the lower of the plan limit and the fixed cap", () => {
    expect(limitState(3, 5, 20)).toEqual({ count: 3, limit: 5, reached: false, source: "plan" });
    expect(limitState(5, 5, 20)).toMatchObject({ reached: true, source: "plan" });
    expect(limitState(3, null, 20)).toEqual({ count: 3, limit: 20, reached: false, source: "cap" });
    expect(limitState(20, null, 20)).toMatchObject({ reached: true, source: "cap" });
    expect(limitState(20, 50, 20)).toMatchObject({ limit: 20, source: "cap" });
  });
});
