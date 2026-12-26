import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAP_PADDING_PX,
  MAP_VIEWPORT_PHONE,
  MAP_VIEWPORT_TABLET,
  MAX_UNIT_PX,
  MIN_HIT_PX,
  MIN_UNIT_PX,
  CALLING_MARKER,
  callingMarkerPlacement,
  computeMapLayout,
  findOverlaps,
  mapFitViewport,
  rectsOverlap,
  tableDensity,
  unitSize,
  type GeometryArea,
  type GeometryElement,
  type GeometryTable,
} from "./map-geometry";

// ---------------------------------------------------------------- seeded layouts
// The seeded rooms are read from the SQL itself, so this test cannot drift from it: the demo restaurant lives in
// the demo seed migration (private.seed_demo_tenant), the other tenants in supabase/seed-fixtures.sql.
type Seeded = Omit<GeometryArea, "tables" | "elements"> & {
  name: string;
  tenant: string;
  tables: GeometryTable[];
  elements: GeometryElement[];
};

function seededAreas(): Seeded[] {
  const sql = [
    "../../../../supabase/migrations/20261228000000_demo_seed_sample_floor.sql",
    "../../../../supabase/seed-fixtures.sql",
  ]
    .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
    .join("\n");
  const areas = new Map<string, Seeded>();
  for (const m of sql.matchAll(
    /\('(a0[0-9a-f-]+)', '([0-9a-f-]+)', '([^']+)', \d+, (\d+), (\d+)\)/g,
  )) {
    areas.set(m[1]!, {
      name: m[3]!,
      tenant: m[2]!,
      grid_width: Number(m[4]),
      grid_height: Number(m[5]),
      tables: [],
      elements: [],
    });
  }
  for (const m of sql.matchAll(
    /\('(d0[0-9a-f-]+)', '[0-9a-f-]+', '(a0[0-9a-f-]+)', '([^']+)', \d+, '(square|rectangle|stool)', (\d+), (\d+), (\d+), (\d+)\)/g,
  )) {
    areas.get(m[2]!)!.tables.push({
      id: m[1]!,
      label: m[3]!,
      shape: m[4] as GeometryTable["shape"],
      width: Number(m[5]),
      height: Number(m[6]),
      pos_x: Number(m[7]),
      pos_y: Number(m[8]),
    });
  }
  for (const m of sql.matchAll(
    /\('(e0[0-9a-f-]+)', '[0-9a-f-]+', '(a0[0-9a-f-]+)', '(?:bar|wall|entrance)', (\d+), (\d+), (\d+), (\d+), (?:'[^']*'|null)\)/g,
  )) {
    areas.get(m[2]!)!.elements.push({
      id: m[1]!,
      pos_x: Number(m[3]),
      pos_y: Number(m[4]),
      width: Number(m[5]),
      height: Number(m[6]),
    });
  }
  return [...areas.values()];
}

const SEEDED = seededAreas();

describe("seeded layouts", () => {
  it("reads every seeded area", () => {
    expect(SEEDED.map((a) => a.name).sort()).toEqual(
      [
        "E2E",
        "E2E",
        "Grădina",
        "Main room",
        "Main room",
        "Main room",
        "Sala",
        "Sala mare",
        "Salon",
        "Terasa",
        "Terasă",
      ].sort(),
    );
    for (const a of SEEDED) {
      expect(a.tables.length).toBeGreaterThan(0);
    }
    // one of each kind of table across the seed
    const shapes = new Set(SEEDED.flatMap((a) => a.tables.map((t) => t.shape)));
    expect([...shapes].sort()).toEqual(["rectangle", "square", "stool"]);
  });

  describe.each(SEEDED.map((a) => [`${a.name} (${a.grid_width}x${a.grid_height})`, a] as const))(
    "%s",
    (_name, area) => {
      const layout = computeMapLayout(area, mapFitViewport(MAP_VIEWPORT_TABLET));
      it("fits the tablet map viewport without panning", () => {
        expect(layout.pans).toBe(false);
        expect(layout.canvas.width).toBeLessThanOrEqual(mapFitViewport(MAP_VIEWPORT_TABLET).width);
        expect(layout.canvas.height).toBeLessThanOrEqual(
          mapFitViewport(MAP_VIEWPORT_TABLET).height,
        );
      });

      it("never draws a grid unit smaller than 44 px", () => {
        expect(layout.unit).toBeGreaterThanOrEqual(MIN_UNIT_PX);
      });

      it("gives every table a hit area of at least 44 px and none overlap", () => {
        for (const t of layout.tables) {
          expect(t.hit.width).toBeGreaterThanOrEqual(MIN_HIT_PX);
          expect(t.hit.height).toBeGreaterThanOrEqual(MIN_HIT_PX);
        }
        expect(findOverlaps(layout.tables.map((t) => ({ id: t.id, rect: t.hit })))).toEqual([]);
      });

      it("keeps tables and elements inside the canvas, and tables off the elements", () => {
        const canvas = { x: 0, y: 0, ...layout.canvas };
        const inside = (r: { x: number; y: number; width: number; height: number }) =>
          r.x >= 0 && r.y >= 0 && r.x + r.width <= canvas.width && r.y + r.height <= canvas.height;
        for (const t of layout.tables) expect(inside(t.drawn)).toBe(true);
        for (const e of layout.elements) expect(inside(e.rect)).toBe(true);
        const clashes = layout.tables.flatMap((t) =>
          layout.elements.filter((e) => rectsOverlap(t.drawn, e.rect)).map((e) => [t.id, e.id]),
        );
        expect(clashes).toEqual([]);
      });
    },
  );
});

// ------------------------------------------------------------------ unit tests
const table = (over: Partial<GeometryTable> = {}): GeometryTable => ({
  id: "t",
  label: "T",
  shape: "square",
  width: 2,
  height: 2,
  pos_x: 0,
  pos_y: 0,
  ...over,
});
const area = (over: Partial<GeometryArea> = {}): GeometryArea => ({
  grid_width: 10,
  grid_height: 6,
  tables: [table()],
  elements: [],
  ...over,
});

describe("unitSize", () => {
  it("fits the viewport (the tighter axis decides)", () => {
    expect(unitSize({ width: 10, height: 10 }, { width: 600, height: 500 })).toBe(50);
    expect(unitSize({ width: 10, height: 10 }, { width: 500, height: 600 })).toBe(50);
  });
  it("never goes below 44 px", () => {
    expect(unitSize({ width: 20, height: 14 }, { width: 358, height: 560 })).toBe(MIN_UNIT_PX);
  });
  it("is capped so small rooms stay in proportion", () => {
    expect(unitSize({ width: 4, height: 4 }, { width: 1200, height: 900 })).toBe(MAX_UNIT_PX);
  });
});

describe("computeMapLayout", () => {
  it("scales grid units to pixels and does not pan when the canvas fits", () => {
    const l = computeMapLayout(area(), { width: 500, height: 300 });
    expect(l.unit).toBe(50);
    expect(l.canvas).toEqual({ width: 500, height: 300 });
    expect(l.pans).toBe(false);
    // 2x2 square at the origin: 100 px cell, drawn with a small gap around it
    expect(l.tables[0]!.hit).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(l.tables[0]!.drawn.width).toBeLessThan(100);
  });

  it("pans instead of shrinking when the area does not fit at 44 px", () => {
    const l = computeMapLayout(area({ grid_width: 30 }), { width: 600, height: 400 });
    expect(l.unit).toBe(MIN_UNIT_PX);
    expect(l.canvas.width).toBe(30 * MIN_UNIT_PX);
    expect(l.pans).toBe(true);
  });

  it("pans vertically when only the height overflows", () => {
    const l = computeMapLayout(area({ grid_height: 20 }), { width: 900, height: 400 });
    expect(l.unit).toBe(MIN_UNIT_PX);
    expect(l.pans).toBe(true);
  });

  it("pans on a phone for a room that fits a tablet", () => {
    const room = area({ grid_width: 20, grid_height: 14 });
    expect(computeMapLayout(room, MAP_VIEWPORT_PHONE).pans).toBe(true);
    expect(computeMapLayout(room, MAP_VIEWPORT_PHONE).unit).toBe(MIN_UNIT_PX);
  });

  it("does not pan a small terrace on a phone", () => {
    const l = computeMapLayout(area({ grid_width: 7, grid_height: 5 }), MAP_VIEWPORT_PHONE);
    expect(l.pans).toBe(false);
  });

  it("draws a stool smaller than its 44 px hit area", () => {
    const stool = table({ shape: "stool", width: 1, height: 1, pos_x: 3, pos_y: 2 });
    const l = computeMapLayout(area({ tables: [stool] }), { width: 100, height: 100 });
    const [box] = l.tables;
    expect(l.unit).toBe(MIN_UNIT_PX);
    expect(box!.drawn.width).toBeLessThan(MIN_HIT_PX);
    expect(box!.hit).toEqual({ x: 3 * 44, y: 2 * 44, width: 44, height: 44 });
    // the drawn shape sits inside, centred in, the hit area
    expect(box!.drawn.x).toBeGreaterThan(box!.hit.x);
    expect(box!.drawn.x + box!.drawn.width).toBeLessThan(box!.hit.x + box!.hit.width);
  });

  it("places elements on the scaled grid", () => {
    const l = computeMapLayout(
      area({ elements: [{ id: "bar", pos_x: 4, pos_y: 1, width: 3, height: 1 }] }),
      { width: 500, height: 300 },
    );
    expect(l.elements).toEqual([{ id: "bar", rect: { x: 200, y: 50, width: 150, height: 50 } }]);
  });
});

describe("overlap checks", () => {
  it("treats rects that only touch as not overlapping", () => {
    const a = { x: 0, y: 0, width: 44, height: 44 };
    expect(rectsOverlap(a, { x: 44, y: 0, width: 44, height: 44 })).toBe(false);
    expect(rectsOverlap(a, { x: 43, y: 0, width: 44, height: 44 })).toBe(true);
  });

  it("reports the overlapping pairs", () => {
    const boxes = [
      { id: "a", rect: { x: 0, y: 0, width: 50, height: 50 } },
      { id: "b", rect: { x: 40, y: 40, width: 50, height: 50 } },
      { id: "c", rect: { x: 200, y: 0, width: 50, height: 50 } },
    ];
    expect(findOverlaps(boxes)).toEqual([["a", "b"]]);
  });

  it("detects tables placed on top of each other", () => {
    const l = computeMapLayout(
      area({ tables: [table({ id: "a" }), table({ id: "b", pos_x: 1 })] }),
      { width: 500, height: 300 },
    );
    expect(findOverlaps(l.tables.map((t) => ({ id: t.id, rect: t.hit })))).toEqual([["a", "b"]]);
  });
});

describe("mapFitViewport", () => {
  it("leaves room for the padding on every side", () => {
    expect(mapFitViewport({ width: 896, height: 595 })).toEqual({
      width: 896 - 2 * MAP_PADDING_PX,
      height: 595 - 2 * MAP_PADDING_PX,
    });
  });
  it("makes a canvas that exactly fills the box pan, so the focus ring is never clipped", () => {
    const room = area({ grid_width: 20, grid_height: 12 }); // 880x528 at 44 px
    expect(computeMapLayout(room, mapFitViewport({ width: 880, height: 528 })).pans).toBe(true);
    expect(computeMapLayout(room, mapFitViewport({ width: 896, height: 595 })).pans).toBe(false);
  });
});

describe("tableDensity", () => {
  it("is compact for a 2x2 square at 44 px per unit and wide from 3 units", () => {
    expect(tableDensity({ width: 84 })).toBe("compact");
    expect(tableDensity({ width: 128 })).toBe("wide");
  });
});

describe("callingMarkerPlacement", () => {
  const hit = { x: 100, y: 100, width: 100, height: 100 };
  it("hangs below the tile when the space is free", () => {
    const far = { x: 100, y: 400, width: 100, height: 100 };
    expect(callingMarkerPlacement(hit, [far])).toEqual({ x: 100, y: 200, placement: "below" });
  });
  it("is still below when a neighbour only touches the marker's edge", () => {
    const touching = { x: 100, y: 244, width: 100, height: 100 };
    expect(callingMarkerPlacement(hit, [touching]).placement).toBe("below");
  });
  it("moves inside the tile's footprint when a table sits right under it", () => {
    const under = { x: 100, y: 200, width: 100, height: 100 };
    expect(callingMarkerPlacement(hit, [under])).toEqual({
      x: 100,
      y: 200 - CALLING_MARKER.height,
      placement: "inside",
    });
  });
  it("counts a table below and a little to the side as taken, when the marker reaches it", () => {
    const side = { x: 180, y: 210, width: 100, height: 100 };
    expect(callingMarkerPlacement(hit, [side]).placement).toBe("inside");
  });
});
