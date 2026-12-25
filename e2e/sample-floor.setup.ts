import { rmSync, writeFileSync } from "node:fs";
import { expect, test as setup } from "@playwright/test";
import { SAMPLE_FLOOR_SNAPSHOT, sampleFloor } from "./pos-support";

// Spec 013 AC 6: E2E never relies on the demo tenant's sample orders and never changes them (they sit on
// S2, S4, T2 and B3; the POS specs use only the "E2E" area). This setup records the floor before any other
// project runs; `sample-floor-guard.spec.ts` compares it at the end.
setup("record the sample floor (4 open orders on S2, S4, T2, B3)", async () => {
  rmSync(SAMPLE_FLOOR_SNAPSHOT, { force: true }); // never compare with a stale file
  const floor = await sampleFloor();
  expect(floor.map((o) => o.table)).toEqual(["B3", "S2", "S4", "T2"]);
  for (const order of floor) {
    expect(order.status, order.table).toBe("open");
    expect(order.lines.length, order.table).toBeGreaterThan(0);
  }
  const bill = floor.find((o) => o.table === "T2")!;
  expect(bill.billRequested).toBe(true);
  expect(bill.payments).toHaveLength(1);
  writeFileSync(SAMPLE_FLOOR_SNAPSHOT, JSON.stringify(floor));
});
