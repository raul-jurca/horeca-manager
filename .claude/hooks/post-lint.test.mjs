import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { planLint } from "./post-lint.mjs";
import { parseWorktrees, listRoots } from "./roots.mjs";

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
    root: ROOT,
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

const id = (p) => p;

test("sibling worktrees: the owning worktree supplies root and eslint config", () => {
  const two = new Set([
    "/work/repo/a.ts",
    "/work/wt-1/apps/web/eslint.config.mjs",
    "/work/wt-1/apps/web/lib/b.ts",
    "/work/wt-1/..foo/c.ts",
    "/work/elsewhere/d.ts",
  ]);
  const roots = ["/work/repo", "/work/wt-1"];
  const e = (p) => two.has(p);
  assert.deepEqual(planLint("/work/wt-1/apps/web/lib/b.ts", roots, e, id), {
    abs: "/work/wt-1/apps/web/lib/b.ts",
    root: "/work/wt-1",
    pkgDir: "/work/wt-1/apps/web",
  });
  assert.equal(planLint("/work/repo/a.ts", roots, e, id)?.root, "/work/repo");
  assert.equal(planLint("/work/elsewhere/d.ts", roots, e, id), null);
  // a directory merely named `..foo` is inside the root, not an escape
  assert.equal(planLint("/work/wt-1/..foo/c.ts", roots, e, id)?.root, "/work/wt-1");
});

test("symlinks are resolved before the containment check", () => {
  const e = () => true;
  const real = (p) => (p === "/work/repo/link.ts" ? "/outside/secret.ts" : p);
  assert.equal(planLint("/work/repo/link.ts", ["/work/repo"], e, real), null);
});

test("parseWorktrees / listRoots", () => {
  const out = "worktree /p/main\nHEAD abc\nbranch refs/heads/x\n\nworktree /p/wt-1\nHEAD def\n";
  assert.deepEqual(parseWorktrees(out), ["/p/main", "/p/wt-1"]);
  assert.deepEqual(listRoots("/p/main", () => out), ["/p/main", "/p/wt-1"]);
  assert.deepEqual(
    listRoots("/p/main", () => {
      throw new Error("no git");
    }),
    ["/p/main"],
  );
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
