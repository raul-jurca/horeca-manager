#!/usr/bin/env node
// PreToolUse(Bash) guardrail. Blocks: git push to main, force pushes,
// `supabase db push`, and recursive rm outside the repo root.
// Pure decision logic is exported (decideBash) so it can be tested with node:test.
// Best effort: this is a guardrail against agent mistakes, not a sandbox.
// Known limitations (not closed): symlinks created within the same command, shells fed
// via stdin (`echo ... | bash`), indirection through variables used as the command word
// (`X=rm; $X -rf ...`), interpreters (`node -e`, `python -c`), persistent git config
// or aliases that rewrite a push, `cd` inside subshells (treated as persisting), and
// launching Claude in a different checkout than the one being edited.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SEPARATORS = new Set(["&&", "||", ";", "|", "|&", "&", "\n", "(", ")"]);

/** Split a shell command into segments of tokens, honouring quotes and escapes. */
export function tokenize(input) {
  const segments = [];
  let tokens = [];
  let cur = "";
  let has = false;
  let skipNext = false; // the word after a redirection operator is its target
  const pushTok = () => {
    if (has) {
      if (skipNext) skipNext = false;
      else tokens.push(cur);
    }
    cur = "";
    has = false;
  };
  const pushSeg = () => {
    pushTok();
    if (tokens.length) segments.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === "\\") {
      if (input[i + 1] === "\n") {
        i++;
        continue;
      }
      cur += input[++i] ?? "";
      has = true;
    } else if (c === "'") {
      const end = input.indexOf("'", i + 1);
      const stop = end === -1 ? input.length : end;
      cur += input.slice(i + 1, stop);
      has = true;
      i = stop;
    } else if (c === '"') {
      i++;
      while (i < input.length && input[i] !== '"') {
        if (input[i] === "\\" && i + 1 < input.length) i++;
        cur += input[i++];
      }
      has = true;
    } else if (c === "#" && !has) {
      while (i < input.length && input[i] !== "\n") i++;
      i--;
    } else if (c === ">" || c === "<") {
      if (has && /^\d+$/.test(cur)) {
        cur = "";
        has = false; // fd number such as the 2 in 2>&1
      }
      pushTok();
      while ("<>&|".includes(input[i + 1] ?? "") && input[i + 1] !== undefined) {
        if (input[i + 1] === "|" && input[i] !== ">") break;
        i++;
      }
      skipNext = true;
    } else if (c === " " || c === "\t") {
      pushTok();
    } else if ("&|;\n()".includes(c)) {
      pushSeg();
      if ((c === "&" || c === "|") && input[i + 1] === c) i++;
    } else {
      cur += c;
      has = true;
    }
  }
  pushSeg();
  return segments;
}

/** Contents of $(...) and `...` substitutions (innermost, best effort). */
function substitutions(input) {
  const out = [];
  for (const m of input.matchAll(/\$\(([^()]*)\)/g)) out.push(m[1]);
  for (const m of input.matchAll(/`([^`]*)`/g)) out.push(m[1]);
  return out;
}

const SHELLS = new Set(["bash", "sh", "zsh", "dash"]);
const base = (t) => path.basename(t);

function deny(reason) {
  return { block: true, reason };
}
const ALLOW = { block: false };

const isMainRef = (ref) => {
  const r = ref.replace(/^\+/, "").replace(/^refs\/heads\//, "");
  return r === "main";
};

const GIT_VALUE_OPTS = new Set(["-C", "-c", "--config-env", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);
const PUSH_CONFIG = /^(remote\..+\.(push|mirror)|push\.default)[=]/;
const FORCE_OPTS = ["--force", "--force-with-lease", "--force-if-includes"];
const WIDE_OPTS = ["--all", "--mirror", "--branches"];
const PUSH_VALUE_OPTS = new Set(["--repo", "-o", "--push-option", "--receive-pack", "--exec"]);

function checkGitPush(args, ctx) {
  // args: tokens after `git`
  let i = 0;
  let dir = ctx.cwd; // null when unknown (after an unresolvable cd)
  while (i < args.length && args[i].startsWith("-")) {
    if ((args[i] === "-c" || args[i] === "--config-env") && PUSH_CONFIG.test(args[i + 1] ?? ""))
      return deny("Overriding the push destination through git config is blocked.");
    if (args[i] === "-C" && args[i + 1]) dir = dir && !/\$/.test(args[i + 1]) ? path.resolve(dir, args[i + 1]) : null;
    i += GIT_VALUE_OPTS.has(args[i]) ? 2 : 1;
  }
  if (args[i] !== "push") return ALLOW;
  const rest = args.slice(i + 1);
  const positionals = [];
  let endOfOpts = false;
  for (let j = 0; j < rest.length; j++) {
    const a = rest[j];
    if (!endOfOpts && a === "--") {
      endOfOpts = true;
    } else if (!endOfOpts && a.startsWith("--")) {
      const name = a.split("=")[0];
      // git accepts unambiguous abbreviations (--force-w, --mir), so match prefixes
      if (name.length >= 3 && FORCE_OPTS.some((f) => f.startsWith(name)))
        return deny("Force pushes are blocked. Push normally, or ask the product owner.");
      if (name.length >= 3 && WIDE_OPTS.some((f) => f.startsWith(name)))
        return deny(`git push ${name} would include main and is blocked. Push the feature branch by name.`);
      if (PUSH_VALUE_OPTS.has(name) && !a.includes("=")) j++;
    } else if (!endOfOpts && a.startsWith("-") && a.length > 1) {
      if (/^-[A-Za-z]*f/.test(a))
        return deny("Force pushes are blocked. Push normally, or ask the product owner.");
      if (a === "-o") j++;
    } else {
      positionals.push(a);
    }
  }
  const [, ...refspecs] = positionals;
  for (const spec of refspecs) {
    if (/[$`]/.test(spec))
      return deny("A refspec with an unresolved shell expansion is blocked; write the branch name out.");
    if (spec.startsWith("+"))
      return deny("Force pushes (+refspec) are blocked. Push normally, or ask the product owner.");
    const dest = spec.includes(":") ? spec.slice(spec.lastIndexOf(":") + 1) : spec;
    if (isMainRef(dest))
      return deny("Pushing to main is blocked. Push a feature branch and open a pull request.");
  }
  const noExplicitDest = refspecs.length === 0 || refspecs.every((s) => s === "HEAD" || s === "@");
  if (noExplicitDest) {
    const branch = dir ? ctx.getBranch(dir) : "";
    if (branch === "main" || branch === "")
      return deny(
        "The current branch is main (or could not be determined); pushing it is blocked. Create a feature branch first.",
      );
  }
  return ALLOW;
}

function checkSupabase(args) {
  const pos = args.filter((a) => !a.startsWith("-"));
  for (let j = 0; j + 1 < pos.length; j++)
    if (pos[j] === "db" && pos[j + 1] === "push")
      return deny("`supabase db push` is blocked. Schema changes go through migrations and `pnpm db:reset`.");
  return ALLOW;
}

function resolveInside(p, ctx, allowRoot = false) {
  if (/\$(?!\{?HOME\b)|`|\{[^}]*,/.test(p)) return false; // unknown variable / brace expansion
  let q = p.replace(/\$\{?HOME\}?/g, ctx.home);
  if (q === "~" || q.startsWith("~/")) q = ctx.home + q.slice(1);
  else if (q.startsWith("~")) return false; // ~user
  if (!ctx.cwd && !path.isAbsolute(q)) return false; // cwd unknown after an unresolvable cd
  const abs = ctx.realpath(path.resolve(ctx.cwd ?? ctx.root, q));
  const root = ctx.realpath(ctx.root);
  if (abs === root) return allowRoot; // rm refuses the root itself; find may walk it
  return abs.startsWith(root + path.sep);
}

function checkRm(args, ctx, viaXargs) {
  let recursive = false;
  const paths = [];
  let end = false;
  for (const a of args) {
    if (!end && a === "--") end = true;
    else if (!end && a.startsWith("--")) {
      if (a === "--recursive") recursive = true;
    } else if (!end && a.startsWith("-") && a.length > 1) {
      if (/[rR]/.test(a)) recursive = true;
    } else paths.push(a);
  }
  if (!recursive) return ALLOW;
  if (viaXargs) return deny("Recursive rm fed by xargs has unknown targets and is blocked.");
  for (const p of paths) {
    if (!resolveInside(p, ctx))
      return deny(`Recursive rm outside the repo root is blocked (${p}). Repo root: ${ctx.root}`);
  }
  return ALLOW;
}

function checkFind(args, ctx) {
  const paths = [];
  for (const a of args) {
    if (a.startsWith("-") || a === "(" || a === "!") break;
    paths.push(a);
  }
  const risky =
    args.includes("-delete") ||
    (args.some((a) => ["-exec", "-execdir", "-ok", "-okdir"].includes(a)) &&
      args.some((a) => base(a) === "rm"));
  if (!risky) return ALLOW;
  const outside = (paths.length ? paths : ["."]).find((p) => !resolveInside(p, ctx, true));
  return outside ? deny(`find with -delete/-exec rm outside the repo root is blocked (${outside}).`) : ALLOW;
}

function applyCd(tokens, ctx) {
  const target = tokens[1];
  if (!target || target === "-" || /\$(?!\{?HOME\b)|`/.test(target) || /^~[^/]/.test(target)) {
    ctx.cwd = null;
    return;
  }
  let t = target.replace(/\$\{?HOME\}?/g, ctx.home);
  if (t === "~" || t.startsWith("~/")) t = ctx.home + t.slice(1);
  if (!ctx.cwd && !path.isAbsolute(t)) return;
  ctx.cwd = path.resolve(ctx.cwd ?? ctx.root, t);
}

function checkSegment(tokens, ctx, depth) {
  const cmd0 = base(tokens[0] ?? "");
  if (cmd0 === "cd" || cmd0 === "pushd") applyCd(tokens, ctx);
  // The command word may hide behind wrappers with option values (timeout 5, nice -n 5,
  // env -u X, sudo -u root, xargs -I{}), so inspect every token position.
  for (let i = 0; i < tokens.length; i++) {
    const name = base(tokens[i]);
    const args = tokens.slice(i + 1);
    let r = ALLOW;
    if (name === "git") r = checkGitPush(args, ctx);
    else if (/^supabase(@.*)?$/.test(name)) r = checkSupabase(args);
    else if (name === "rm") r = checkRm(args, ctx, tokens.slice(0, i).some((t) => base(t) === "xargs"));
    else if (name === "find") r = checkFind(args, ctx);
    else if (depth < 5 && name === "eval") r = decide(args.join(" "), ctx, depth + 1);
    else if (depth < 5 && (tokens[i] === "-S" || tokens[i] === "--split-string") && args[0])
      r = decide(args[0], ctx, depth + 1); // env -S 'cmd ...'
    else if (depth < 5 && SHELLS.has(name)) {
      const k = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a));
      if (k !== -1 && args[k + 1] !== undefined) r = decide(args[k + 1], ctx, depth + 1);
    }
    if (r.block) return r;
  }
  return ALLOW;
}

function decide(command, ctx, depth) {
  const local = { ...ctx }; // cd tracking must not leak out of nested evaluations
  const parts = [command, ...substitutions(command)];
  for (const part of parts) {
    for (const seg of tokenize(part)) {
      const r = checkSegment(seg, local, depth);
      if (r.block) return r;
    }
  }
  return ALLOW;
}

/** Existing ancestors are resolved through symlinks; the non-existing tail is kept. */
export function defaultRealpath(p) {
  let cur = p;
  const tail = [];
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) return p;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  return path.join(fs.realpathSync(cur), ...tail);
}

/**
 * @param {string} command  Bash command line
 * @param {{root: string, cwd?: string, home?: string, getBranch?: (dir:string)=>string, realpath?: (p:string)=>string}} opts
 * @returns {{block: boolean, reason?: string}}
 */
export function decideBash(command, opts) {
  const ctx = {
    root: opts.root,
    cwd: opts.cwd ?? opts.root,
    home: opts.home ?? os.homedir(),
    getBranch: opts.getBranch ?? gitBranch,
    realpath: opts.realpath ?? defaultRealpath,
  };
  return decide(command, ctx, 0);
}

function gitBranch(dir) {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    }).trim();
  } catch {
    return "";
  }
}

function main() {
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, "utf8"));
  } catch {
    process.exit(0); // unreadable input: do not block
  }
  const command = input?.tool_input?.command;
  if (typeof command !== "string") process.exit(0);
  const root =
    process.env.CLAUDE_PROJECT_DIR || path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
  let result;
  try {
    result = decideBash(command, { root, cwd: input.cwd || root });
  } catch (e) {
    result = { block: true, reason: `guard failed to analyse the command (${e?.message}); failing closed.` };
  }
  if (result.block) {
    process.stderr.write(`Blocked by .claude/hooks/bash-guard.mjs: ${result.reason}\n`);
    process.exit(2);
  }
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
