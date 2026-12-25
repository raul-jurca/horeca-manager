import { describe, expect, it } from "vitest";
import { robotsFor } from "./robots";

describe("robotsFor", () => {
  it("is noindex without a menu", () => {
    expect(robotsFor({ has_menu: false })).toEqual({ robots: { index: false, follow: false } });
  });
  it("leaves indexing alone with a menu", () => {
    expect(robotsFor({ has_menu: true })).toEqual({});
  });
});
