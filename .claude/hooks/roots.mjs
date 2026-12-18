// Shared helper: the set of checkouts the hooks treat as "inside the project".
import { execFileSync } from "node:child_process";

/** Parse `git worktree list --porcelain` output into a list of absolute worktree paths. */
export function parseWorktrees(porcelain) {
  const out = [];
  for (const line of String(porcelain).split("\n")) {
    if (line.startsWith("worktree ") && line.length > 9) out.push(line.slice(9));
  }
  return out;
}

/**
 * Every worktree of the repository at `projectDir` (the launch checkout plus sibling
 * `wt-<n>` worktrees). Falls back to `[projectDir]` if git fails.
 */
export function listRoots(projectDir, run = execFileSync) {
  let roots = [];
  try {
    const out = run("git", ["-C", projectDir, "worktree", "list", "--porcelain"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    });
    roots = parseWorktrees(out);
  } catch {
    roots = [];
  }
  if (!roots.includes(projectDir)) roots.unshift(projectDir);
  return roots;
}
