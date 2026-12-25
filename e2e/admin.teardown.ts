import { test as teardown } from "@playwright/test";
import { resetFormatTenant } from "./admin-support";

// After the `admin` project: leave e2e-format as seeded for the next run.
teardown("restore e2e-format to its seeded money format", async () => {
  await resetFormatTenant();
});
