import { test as setup } from "@playwright/test";
import { cleanAllE2eTables } from "./pos-support";

// Runs once before the `pos` project (spec 003, AC 34): clears orders on the "E2E" area tables of
// both tenants. Refuses to run unless the Supabase URL is local.
setup("clean the E2E area tables", async () => {
  await cleanAllE2eTables();
});
