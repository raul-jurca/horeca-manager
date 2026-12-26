import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RATE_LIMITS } from "@repo/shared";

const APP = fileURLToPath(new URL("../../app", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
      ? [readFileSync(path, "utf8")]
      : [];
  });
}

// A source scan, so a bucket that only appears in a comment would pass: it is a net against a forgotten action. The
// per-action tests (`app/**/actions.test.ts`) are what prove the order and the refusal.
describe("RATE_LIMITS buckets (spec 007 AC 10)", () => {
  const code = sources(APP).join("\n");

  it.each(Object.keys(RATE_LIMITS))("%s is taken by a Server Action", (bucket) => {
    expect(code).toContain(`bucket: "${bucket}"`);
  });

  it("no action takes a bucket that is not in the table", () => {
    const used = [...code.matchAll(/bucket: "([\w.-]+)"/g)].map((m) => m[1]);
    for (const bucket of used) expect(Object.keys(RATE_LIMITS)).toContain(bucket);
  });
});
