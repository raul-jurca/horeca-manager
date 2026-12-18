#!/usr/bin/env node
// PostToolUse(Edit|Write|MultiEdit): run ESLint --fix and Prettier --write on the
// edited .ts/.tsx file only. Never blocks: always exits 0; remaining lint errors are
// reported to Claude via additionalContext. Silently skips if tools are missing.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ESLINT_CONFIGS = ["eslint.config.mjs", "eslint.config.js", "eslint.config.cjs", "eslint.config.ts"];

/** Decide what to run for a file. Returns null when the file should be skipped. */
export function planLint(filePath, root, exists = fs.existsSync) {
  if (typeof filePath !== "string" || !/\.tsx?$/.test(filePath) || /\.d\.ts$/.test(filePath)) return null;
  const abs = path.resolve(filePath);
  const rel = path.relative(root, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  if (rel.split(path.sep).includes("node_modules")) return null;
  if (!exists(abs)) return null;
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
  return { abs, pkgDir };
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
    const plan = planLint(input?.tool_input?.file_path, root);
    if (!plan) return;
    let report = "";
    if (plan.pkgDir) {
      const r = run(
        path.join(plan.pkgDir, "node_modules/.bin/eslint"),
        ["--fix", "--no-warn-ignored", plan.abs],
        plan.pkgDir,
        15000,
      );
      if (r && (r.status === 1 || r.status === 2)) {
        report = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
      }
    }
    run(
      path.join(root, "node_modules/.bin/prettier"),
      ["--write", "--ignore-unknown", plan.abs],
      root,
      8000,
    );
    if (report) {
      const text = report.length > 3000 ? `${report.slice(0, 3000)}\n...(truncated)` : report;
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: "PostToolUse",
            additionalContext: `ESLint reported problems that --fix could not resolve in ${path.relative(root, plan.abs)}:\n${text}`,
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
