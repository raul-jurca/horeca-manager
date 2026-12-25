import { test as setup } from "@playwright/test";
import { resetFormatTenant } from "./admin-support";

// Before the `admin` project: e2e-format is back to RON / "lei" even if an earlier run died halfway.
setup("reset e2e-format to its seeded money format", async () => {
  await resetFormatTenant();
});
