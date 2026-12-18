import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { planLint } from "./post-lint.mjs";

const ROOT = "/work/repo";
const files = new Set([
  "/work/repo/apps/web/eslint.config.mjs",
  "/work/repo/apps/web/lib/a.ts",
  "/work/repo/apps/web/app/p.tsx",
  "/work/repo/e2e/x.ts",
  "/work/repo/apps/web/types.d.ts",
  "/work/repo/apps/web/node_modules/m/i.ts",
  "/outside/a.ts",
]);
const ex = (p) => files.has(p);

test("ts/tsx inside the repo are planned with the owning package", () => {
  assert.deepEqual(planLint("/work/repo/apps/web/lib/a.ts", ROOT, ex), {
    abs: "/work/repo/apps/web/lib/a.ts",
    pkgDir: "/work/repo/apps/web",
  });
  assert.equal(planLint("/work/repo/apps/web/app/p.tsx", ROOT, ex)?.pkgDir, "/work/repo/apps/web");
});

test("files without an ESLint config only get Prettier", () => {
  assert.equal(planLint("/work/repo/e2e/x.ts", ROOT, ex)?.pkgDir, null);
});

test("skips non-ts, outside-repo, d.ts, node_modules and missing files", () => {
  assert.equal(planLint("/work/repo/README.md", ROOT, ex), null);
  assert.equal(planLint("/outside/a.ts", ROOT, ex), null);
  assert.equal(planLint("/work/repo/apps/web/types.d.ts", ROOT, ex), null);
  assert.equal(planLint("/work/repo/apps/web/node_modules/m/i.ts", ROOT, ex), null);
  assert.equal(planLint("/work/repo/apps/web/gone.ts", ROOT, ex), null);
  assert.equal(planLint(undefined, ROOT, ex), null);
});

test("script exits 0 on garbage input", () => {
  const r = spawnSync("node", [new URL("./post-lint.mjs", import.meta.url).pathname], {
    input: "not json",
    encoding: "utf8",
  });
  assert.equal(r.status, 0);
});

test("bash-guard script: exit 2 with stderr on block, 0 on allow", () => {
  const script = new URL("./bash-guard.mjs", import.meta.url).pathname;
  const run = (command) =>
    spawnSync("node", [script], {
      input: JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: process.cwd() }),
      encoding: "utf8",
    });
  const b = run("git push --force");
  assert.equal(b.status, 2);
  assert.match(b.stderr, /Force pushes/);
  assert.equal(run("echo hi").status, 0);
});
