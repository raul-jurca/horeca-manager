#!/usr/bin/env node
// PostToolUse(Edit|Write|MultiEdit): run ESLint --fix and Prettier --write on the
// edited .ts/.tsx file only. Never blocks: always exits 0; remaining lint errors are
// reported to Claude via additionalContext. Silently skips if tools are missing.
//
// Roots: Claude is launched in one checkout (CLAUDE_PROJECT_DIR) but agents edit files in
// sibling worktrees (`../wt-<n>`). The file's owning worktree (from `git worktree list`)
// supplies the ESLint config dir and the node_modules/.bin binaries.
//
// Fail-open note: the hooks run from the launch checkout's .claude/hooks. If that script is
// missing, or stdin cannot be parsed, Claude Code sees a non-2 exit and treats it as
// non-blocking. That is acceptable for a cooperative guardrail.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { listRoots } from "./roots.mjs";

const ESLINT_CONFIGS = ["eslint.config.mjs", "eslint.config.js", "eslint.config.cjs", "eslint.config.ts"];

const safeRealpath = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};

/** `rel` (path.relative result) escapes its base? A dir merely named `..foo` does not. */
const escapes = (rel) => rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel);

/**
 * Decide what to run for a file. Returns null when the file should be skipped.
 * `roots` is a list of worktree roots (a single string is accepted too).
 */
export function planLint(filePath, roots, exists = fs.existsSync, realpath = safeRealpath) {
  if (typeof filePath !== "string" || !/\.tsx?$/.test(filePath) || /\.d\.ts$/.test(filePath)) return null;
  const given = path.resolve(filePath);
  if (!exists(given)) return null;
  const abs = realpath(given);
  // The owning worktree is the deepest root that strictly contains the (real) file.
  let root = null;
  for (const r of [roots].flat()) {
    const real = realpath(r);
    if (escapes(path.relative(real, abs))) continue;
    if (!root || real.length > root.length) root = real;
  }
  if (!root) return null;
  const rel = path.relative(root, abs);
  if (rel.split(path.sep).includes("node_modules")) return null;
  // Nearest ancestor (up to root) that has an ESLint flat config owns the file.
  let dir = path.dirname(abs);
  let pkgDir = null;
  for (;;) {
    if (ESLINT_CONFIGS.some((c) => exists(path.join(dir, c)))) {
      pkgDir = dir;
      break;
    }
    if (dir === root) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return { abs, root, pkgDir };
}

function run(bin, args, cwd, timeout) {
  if (!fs.existsSync(bin)) return null;
  return spawnSync(bin, args, { cwd, encoding: "utf8", timeout });
}

function main() {
  try {
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const root =
      process.env.CLAUDE_PROJECT_DIR || path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
    const plan = planLint(input?.tool_input?.file_path, listRoots(root));
    if (!plan) return;
    const wt = plan.root;
    let report = "";
    if (plan.pkgDir) {
      const pkgEslint = path.join(plan.pkgDir, "node_modules/.bin/eslint");
      const r = run(
        fs.existsSync(pkgEslint) ? pkgEslint : path.join(wt, "node_modules/.bin/eslint"),
        ["--fix", "--no-warn-ignored", plan.abs],
        plan.pkgDir,
        15000,
      );
      if (r && (r.status === 1 || r.status === 2)) {
        report = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
      }
    }
    run(
      path.join(wt, "node_modules/.bin/prettier"),
      ["--write", "--ignore-unknown", plan.abs],
      wt,
      8000,
    );
    if (report) {
      const text = report.length > 3000 ? `${report.slice(0, 3000)}\n...(truncated)` : report;
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: "PostToolUse",
            additionalContext: `ESLint reported problems that --fix could not resolve in ${path.relative(wt, plan.abs)}:\n${text}`,
          },
        }),
      );
    }
  } catch {
    // never fail the edit
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
  process.exit(0);
}
