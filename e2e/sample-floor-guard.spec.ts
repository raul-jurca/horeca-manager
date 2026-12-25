import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { SAMPLE_FLOOR_SNAPSHOT, sampleFloor } from "./pos-support";

// Runs after every other project (see playwright.config.ts): no spec touched the sample orders.
test("after the suite the sample orders are still open and unchanged", async () => {
  expect(existsSync(SAMPLE_FLOOR_SNAPSHOT), "sample-floor-setup did not run").toBe(true);
  const before = JSON.parse(readFileSync(SAMPLE_FLOOR_SNAPSHOT, "utf8"));
  expect(await sampleFloor()).toEqual(before);
});
