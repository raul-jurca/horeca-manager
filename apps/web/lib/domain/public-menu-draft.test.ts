import { describe, expect, it } from "vitest";
import { addDish, draftTitle, isDirty, moveDish, removeDish } from "./public-menu-draft";

describe("addDish", () => {
  it("appends", () => expect(addDish(["a"], "b")).toEqual(["a", "b"]));
  it("refuses a fifth", () => expect(addDish(["a", "b", "c", "d"], "e")).toBeNull());
  it("refuses a duplicate", () => expect(addDish(["a"], "a")).toBeNull());
});

describe("removeDish", () => {
  it("removes one", () => expect(removeDish(["a", "b", "c"], "b")).toEqual(["a", "c"]));
});

describe("moveDish", () => {
  it("moves up and down", () => {
    expect(moveDish(["a", "b", "c"], "c", "up")).toEqual(["a", "c", "b"]);
    expect(moveDish(["a", "b", "c"], "a", "down")).toEqual(["b", "a", "c"]);
  });
  it("the first can't go up, the last can't go down", () => {
    expect(moveDish(["a", "b"], "a", "up")).toBeNull();
    expect(moveDish(["a", "b"], "b", "down")).toBeNull();
  });
  it("ignores an unknown id", () => expect(moveDish(["a"], "z", "up")).toBeNull());
});

describe("draftTitle", () => {
  it("trims and turns blank into null", () => {
    expect(draftTitle("  Ours ")).toBe("Ours");
    expect(draftTitle("   ")).toBeNull();
  });
});

describe("isDirty", () => {
  const base = { shown: true, title: "From us", ids: ["a", "b"] };
  it("is clean when equal", () => expect(isDirty({ ...base }, base)).toBe(false));
  it("sees the toggle, the title and the order", () => {
    expect(isDirty({ ...base, shown: false }, base)).toBe(true);
    expect(isDirty({ ...base, title: "Other" }, base)).toBe(true);
    expect(isDirty({ ...base, ids: ["b", "a"] }, base)).toBe(true);
    expect(isDirty({ ...base, ids: ["a"] }, base)).toBe(true);
  });
  it("treats a blank title as none", () => {
    expect(isDirty({ ...base, title: "  " }, { ...base, title: "" })).toBe(false);
  });
});
