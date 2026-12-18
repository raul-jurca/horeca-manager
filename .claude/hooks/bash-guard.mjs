#!/usr/bin/env node
// PreToolUse(Bash) guardrail. Blocks: git push to main, force pushes,
// `supabase db push`, recursive rm outside the repo root, and every `gh pr merge` except the
// one shape the tech lead may use (see checkGhMerge), plus `gh api` calls that merge PRs, write
// refs or edit branch protection / rulesets.
// Pure decision logic is exported (decideBash) so it can be tested with node:test.
// Best effort: this is a guardrail against agent mistakes, not a sandbox.
// Known limitations (not closed): symlinks created within the same command, shells fed
// via stdin (`echo ... | bash`), indirection through variables used as the command word
// (`X=rm; $X -rf ...`), interpreters (`node -e`, `python -c`), persistent git config
// or aliases that rewrite a push, `cd` inside subshells (treated as persisting), and
// `GIT_CONFIG_*` set in a way the tokenizer cannot see.
//
// Roots: Claude is launched in one checkout (CLAUDE_PROJECT_DIR) but agents work in sibling
// worktrees (`../wt-<n>`). Allowed roots are every worktree of that repository; a path
// strictly inside any root is allowed, a root itself is not (use `git worktree remove`).
//
// The Bash tool runs commands in the user's login shell (zsh on macOS): zsh-only syntax such
// as `=cmd`, `cd +N` and `cd old new` is modelled conservatively.
// Roots come from `git worktree list`, so a worktree added deliberately elsewhere widens them.
//
// Not closed either: `curl` with a token from `gh auth token`, and `gh extension`; GitHub's
// server-side branch protection remains the real control for merges.
//
// Fail-open note: the hooks run from the launch checkout's .claude/hooks. If that script is
// missing, or stdin cannot be parsed, Claude Code sees a non-2 exit and treats it as
// non-blocking. That is acceptable for a cooperative guardrail.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { listRoots } from "./roots.mjs";

const SEPARATORS = new Set(["&&", "||", ";", "|", "|&", "&", "\n", "(", ")"]);

/** Parse a heredoc operator at input[i..] (`<<`). Returns null for here-strings (`<<<`). */
function readHeredocOp(input, i) {
  if (input[i + 2] === "<") return null;
  let j = i + 2;
  let strip = false;
  if (input[j] === "-") {
    strip = true;
    j++;
  }
  while (input[j] === " " || input[j] === "\t") j++;
  let delim = "";
  let quoted = false;
  while (j < input.length && !/[\s;&|()<>]/.test(input[j])) {
    const ch = input[j];
    if (ch === "'" || ch === '"') {
      quoted = true;
      const end = input.indexOf(ch, j + 1);
      const stop = end === -1 ? input.length : end;
      delim += input.slice(j + 1, stop);
      j = stop + 1;
    } else if (ch === "\\") {
      quoted = true;
      delim += input[j + 1] ?? "";
      j += 2;
    } else {
      delim += ch;
      j++;
    }
  }
  if (!delim) return null;
  return { delim, quoted, strip, next: j };
}

/** Skip the bodies of pending heredocs starting at `pos` (just after a newline). */
function skipBodies(input, pos, pend) {
  const bodies = [];
  for (const h of pend) {
    let text = "";
    while (pos < input.length) {
      const nl = input.indexOf("\n", pos);
      const line = input.slice(pos, nl === -1 ? input.length : nl);
      pos = nl === -1 ? input.length : nl + 1;
      if ((h.strip ? line.replace(/^\t+/, "") : line) === h.delim) break;
      text += `${line}\n`;
    }
    bodies.push({ text, quoted: h.quoted });
  }
  return { end: pos, bodies };
}

/** Index of the `)` closing the group opened at input[i] === "(" (plain depth count). */
function skipParenGroup(input, i) {
  let depth = 0;
  for (; i < input.length; i++) {
    if (input[i] === "(") depth++;
    else if (input[i] === ")" && --depth === 0) return i;
  }
  return input.length;
}

/** Index of the `}` closing the `${` at input[i]. */
function skipBraceGroup(input, i) {
  let depth = 0;
  for (i += 1; i < input.length; i++) {
    if (input[i] === "{") depth++;
    else if (input[i] === "}" && depth-- === 0) return i;
  }
  return input.length;
}

// Arithmetic `$(( ))` and parameter `${ }` can contain `<<` that is not a heredoc.
const isArith = (input, i) => input[i] === "$" && input[i + 1] === "(" && input[i + 2] === "(";
const isParam = (input, i) => input[i] === "$" && input[i + 1] === "{";
const ANSI_SIMPLE = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v" };

/** Decode an ANSI-C `$'...'` string starting at input[i] === "$". end = closing quote index. */
function decodeAnsiC(input, i) {
  let out = "";
  let j = i + 2;
  for (; j < input.length && input[j] !== "'"; j++) {
    if (input[j] !== "\\") {
      out += input[j];
      continue;
    }
    const n = input[++j] ?? "";
    let m;
    if (n in ANSI_SIMPLE) out += ANSI_SIMPLE[n];
    else if (n === "x" && (m = /^[0-9a-fA-F]{1,2}/.exec(input.slice(j + 1)))) {
      out += String.fromCharCode(parseInt(m[0], 16));
      j += m[0].length;
    } else if ((m = /^[0-7]{1,3}/.exec(input.slice(j)))) {
      out += String.fromCharCode(parseInt(m[0], 8));
      j += m[0].length - 1;
    } else if ((n === "u" || n === "U") && (m = /^[0-9a-fA-F]{1,8}/.exec(input.slice(j + 1)))) {
      out += String.fromCodePoint(Math.min(parseInt(m[0], 16), 0x10ffff));
      j += m[0].length;
    } else out += n;
  }
  return { text: out, end: j };
}

/** Index of the `)` matching a `$(` whose content starts at `start` (input.length if none). */
function matchParen(input, start) {
  let depth = 1;
  let pend = [];
  for (let i = start; i < input.length; i++) {
    const c = input[i];
    if (c === "\\") i++;
    else if (isArith(input, i)) i = skipParenGroup(input, i + 1);
    else if (isParam(input, i)) i = skipBraceGroup(input, i + 1);
    else if (c === "$" && input[i + 1] === "'") i = decodeAnsiC(input, i).end;
    else if (c === "'") {
      const e = input.indexOf("'", i + 1);
      if (e === -1) return input.length;
      i = e;
    } else if (c === '"') {
      i++;
      while (i < input.length && input[i] !== '"') {
        if (input[i] === "\\") i++;
        else if (input[i] === "$" && input[i + 1] === "(") i = matchParen(input, i + 2);
        i++;
      }
    } else if (c === "<" && input[i + 1] === "<") {
      const h = readHeredocOp(input, i);
      if (h) {
        pend.push(h);
        i = h.next - 1;
      } else i += 2;
    } else if (c === "\n" && pend.length) {
      i = skipBodies(input, i + 1, pend).end - 1;
      pend = [];
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return input.length;
}

/** Split a shell command into segments of tokens, honouring quotes, escapes and heredocs. */
export function tokenize(input) {
  const segments = [];
  let tokens = [];
  let cur = "";
  let has = false;
  let skipNext = false; // the word after a redirection operator is its target
  let pend = []; // heredocs whose body starts after the next newline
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
    skipNext = false; // a redirection target never spans a command separator
    if (tokens.length) segments.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (isArith(input, i) || isParam(input, i)) {
      // Kept raw; any command substitution inside is found by substitutions().
      const e = isArith(input, i) ? skipParenGroup(input, i + 1) : skipBraceGroup(input, i + 1);
      cur += input.slice(i, e + 1);
      has = true;
      i = e;
    } else if (c === "(" && input[i + 1] === "(" && !has && tokens.length === 0) {
      i = skipParenGroup(input, i); // `(( expr ))` command
    } else if (c === "$" && input[i + 1] === "'") {
      const d = decodeAnsiC(input, i);
      cur += d.text;
      has = true;
      i = d.end;
    } else if (c === "$" && input[i + 1] === '"') {
      // locale quoting: drop the `$`, the string is then handled as a normal double quote
    } else if (c === "\\") {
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
        if (input[i] === "$" && input[i + 1] === "(") {
          const e = matchParen(input, i + 2); // inspected separately via substitutions()
          cur += input.slice(i, e + 1);
          i = e + 1;
          continue;
        }
        if (input[i] === "\\" && i + 1 < input.length) i++;
        cur += input[i++];
      }
      has = true;
    } else if (c === "#" && !has) {
      while (i < input.length && input[i] !== "\n") i++;
      i--;
    } else if (c === "<" && input[i + 1] === "<" && readHeredocOp(input, i)) {
      const h = readHeredocOp(input, i);
      pushTok();
      pend.push(h);
      i = h.next - 1;
    } else if ((c === ">" || c === "<") && input[i + 1] === "(") {
      pushTok(); // process substitution: the `(` that follows opens a command segment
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
      if (c === "\n" && pend.length) {
        i = skipBodies(input, i + 1, pend).end - 1;
        pend = [];
      }
    } else {
      cur += c;
      has = true;
    }
  }
  pushSeg();
  return segments;
}

/** Contents of $(...) and `...` substitutions (outermost; decide() recurses). */
function substitutions(input, literalQuotes = false) {
  const out = [];
  let pend = [];
  const dollar = (i) => {
    const e = matchParen(input, i + 2);
    out.push(input.slice(i + 2, e));
    return e;
  };
  const tick = (i) => {
    const e = input.indexOf("`", i + 1);
    const stop = e === -1 ? input.length : e;
    out.push(input.slice(i + 1, stop));
    return stop;
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === "\\") i++;
    else if (isArith(input, i) || isParam(input, i)) {
      const e = isArith(input, i) ? skipParenGroup(input, i + 1) : skipBraceGroup(input, i + 1);
      out.push(...substitutions(input.slice(i + 2, e), literalQuotes));
      i = e;
    } else if (c === "$" && input[i + 1] === "'" && !literalQuotes) i = decodeAnsiC(input, i).end;
    else if ((c === "<" || c === ">") && input[i + 1] === "(") {
      const e = matchParen(input, i + 2);
      out.push(input.slice(i + 2, e));
      i = e;
    } else if (c === "'" && !literalQuotes) {
      const e = input.indexOf("'", i + 1);
      if (e === -1) break;
      i = e;
    } else if (c === '"' && !literalQuotes) {
      i++;
      while (i < input.length && input[i] !== '"') {
        if (input[i] === "\\") i++;
        else if (input[i] === "$" && input[i + 1] === "(") i = dollar(i);
        else if (input[i] === "`") i = tick(i);
        i++;
      }
    } else if (c === "$" && input[i + 1] === "(") i = dollar(i);
    else if (c === "`") i = tick(i);
    else if (c === "<" && input[i + 1] === "<") {
      const h = readHeredocOp(input, i);
      if (h) {
        pend.push(h);
        i = h.next - 1;
      } else i += 2;
    } else if (c === "\n" && pend.length) {
      const r = skipBodies(input, i + 1, pend);
      // An unquoted heredoc body still performs command substitution.
      for (const body of r.bodies) if (!body.quoted) out.push(...substitutions(body.text, true));
      i = r.end - 1;
      pend = [];
    }
  }
  return out;
}

const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "tcsh", "csh", "fish"]);
// zsh expands a leading `=cmd` to the command path, so `=git` is git.
const base = (t) => path.basename(t.replace(/^=/, ""));
// Only plain $HOME / ${HOME} are understood; `${HOME/x/y}` and friends are unknown.
const expandHome = (p, home) => p.replace(/\$\{HOME\}|\$HOME(?![A-Za-z0-9_])/g, home);

function deny(reason) {
  return { block: true, reason };
}
const ALLOW = { block: false };

// `refs/heads/main`, `heads/main` and `main` all name the same branch.
const isMainRef = (ref) => ref.replace(/^\+/, "").replace(/^refs\//, "").replace(/^heads\//, "") === "main";

const GIT_VALUE_OPTS = new Set(["-C", "-c", "--config-env", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);
// git config keys are case-insensitive; aliases and includes can smuggle in a push.
const RISKY_CONFIG = /^(alias\.|include\.|includeif\.|remote\..*\.(push|mirror)$|push\.default$)/i;
const FORCE_OPTS = ["--force", "--force-with-lease", "--force-if-includes"];
const WIDE_OPTS = ["--all", "--mirror", "--branches"];
const PUSH_VALUE_OPTS = new Set(["--repo", "-o", "--push-option", "--receive-pack", "--exec"]);

function checkGitPush(args, ctx, viaXargs) {
  // args: tokens after `git`
  let i = 0;
  let dir = ctx.cwd; // null when unknown (after an unresolvable cd)
  while (i < args.length && args[i].startsWith("-")) {
    const cfg =
      args[i] === "-c" || args[i] === "--config-env"
        ? (args[i + 1] ?? "")
        : args[i].startsWith("--config-env=")
          ? args[i].slice("--config-env=".length)
          : null;
    if (cfg !== null && RISKY_CONFIG.test(cfg.split("=")[0]))
      return deny("Overriding push behaviour, aliases or includes through git config is blocked.");
    if (args[i] === "-C" && args[i + 1]) dir = dir && !/\$/.test(args[i + 1]) ? path.resolve(dir, args[i + 1]) : null;
    i += GIT_VALUE_OPTS.has(args[i]) ? 2 : 1;
  }
  if (args[i] === "send-pack" || (args[i] === "subtree" && args.slice(i + 1).includes("push")))
    return deny("git send-pack / git subtree push bypass the push checks and are blocked.");
  if (args[i] !== "push") return ALLOW;
  if (viaXargs) return deny("git push fed by xargs has unknown arguments and is blocked.");
  if (ctx.gitCfg) return deny("git push with GIT_CONFIG_* in the environment is blocked (it can rewrite the destination).");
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
    if (spec.includes("*") || spec === ":")
      return deny("Wildcard or `:` (matching) refspecs can reach main and are blocked. Push the branch by name.");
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

const MERGE_REPO = "raul-jurca/horeca-manager";
const MERGE_HINT =
  "Allowed: `gh pr merge <number> (--squash|--merge) -R raul-jurca/horeca-manager [--delete-branch] [--auto] [--admin] [--subject|--body|--body-file <v>]`, after all CI checks are green.";
const MERGE_BOOL = new Set(["--squash", "--merge", "--delete-branch", "--auto", "--admin"]);
const MERGE_VALUE = new Set(["--subject", "--body", "--body-file", "--repo", "-R"]);

/**
 * `gh pr merge` is allowed only as: explicit numeric PR, exactly one of --squash/--merge, optional
 * --delete-branch/--auto/--admin, optional repo flag naming this repository, optional
 * --subject/--body/--body-file. `args` are the tokens after `merge`; `repo` is a -R/--repo given
 * before the subcommand. Anything else (rebase, unknown flags, URL/branch targets, `--`,
 * short/combined flags, repeated flags) is denied.
 */
function checkGhMerge(args, repo, ctx, viaXargs) {
  const no = (why) => deny(`gh pr merge blocked: ${why}. ${MERGE_HINT}`);
  if (viaXargs) return no("arguments fed by xargs cannot be checked");
  if (ctx.ghEnv) return no("GH_REPO/GH_HOST/GH_TOKEN-style environment overrides can redirect the merge");
  const seen = new Set(repo !== null ? ["--repo"] : []);
  let number = null;
  let strategy = null;
  for (let i = 0; i < args.length; i++) {
    let a = args[i];
    let val;
    if (a.startsWith("--") && a.includes("=")) {
      val = a.slice(a.indexOf("=") + 1);
      a = a.slice(0, a.indexOf("="));
    }
    if (MERGE_BOOL.has(a) && val === undefined) {
      if (seen.has(a)) return no(`repeated flag ${a}`);
      seen.add(a);
      if (a === "--squash" || a === "--merge") {
        if (strategy) return no("exactly one of --squash/--merge is allowed");
        strategy = a;
      }
    } else if (MERGE_VALUE.has(a)) {
      if (val === undefined) val = args[++i];
      if (val === undefined) return no(`${a} needs a value`);
      const key = a === "-R" ? "--repo" : a;
      if (seen.has(key)) return no(`repeated flag ${a}`);
      seen.add(key);
      if (key === "--repo") repo = val;
      if (a === "--body-file" && (val === "-" || !resolveInside(val, ctx)))
        return no("--body-file must be a file inside the repo (it would be published)");
    } else if (/^[1-9][0-9]{0,8}$/.test(a) && val === undefined) {
      if (number) return no("exactly one PR number is allowed");
      number = a;
    } else return no(`unsupported argument ${args[i]}`);
  }
  if (!number) return no("an explicit numeric PR number is required");
  if (!strategy) return no("--squash or --merge is required");
  if (repo === null) return no(`an explicit -R ${MERGE_REPO} is required (the folder, git remotes and gh defaults are not trusted)`);
  if (repo.toLowerCase() !== MERGE_REPO)
    return no(`only ${MERGE_REPO} may be targeted`);
  return ALLOW;
}

const API_FORBIDDEN = /merge|protection|ruleset|git\/refs|enablePullRequestAutoMerge/i;
const API_FIELD_FLAGS = new Set(["-f", "-F", "--field", "--raw-field"]);
const API_VALUE_FLAGS = new Set(["-H", "--header", "-q", "--jq", "-t", "--template", "--hostname", "--cache", "-p", "--preview"]);
const API_BOOL_FLAGS = new Set(["-i", "--include", "--paginate", "--slurp", "--silent", "--verbose"]);

/** `gh api`: no PR merges, ref writes, branch protection / ruleset edits; reads only (graphql: literal, mutation-free queries). */
function checkGhApi(args) {
  const no = (why) =>
    deny(`gh api blocked: ${why}. Merge PRs with \`gh pr merge\`; protection and rulesets are the product owner's.`);
  let method = null;
  let endpoint = null;
  const fieldValues = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (API_FORBIDDEN.test(a)) return no("merge, ref, branch-protection and ruleset endpoints are off limits");
    if (a === "--input" || a.startsWith("--input=")) return no("--input bodies cannot be checked");
    if (a === "-X" || a === "--method") method = args[++i] ?? "?";
    else if (a.startsWith("--method=")) method = a.slice(9);
    else if (a.startsWith("-X")) method = a.slice(2);
    else if (API_FIELD_FLAGS.has(a)) fieldValues.push(args[++i] ?? "");
    else if (/^--(field|raw-field)=/.test(a)) fieldValues.push(a.slice(a.indexOf("=") + 1));
    else if (API_VALUE_FLAGS.has(a)) i++;
    else if (API_BOOL_FLAGS.has(a) || (a.startsWith("--") && a.includes("="))) continue;
    else if (a.startsWith("-")) return no(`flag ${a} is not on the read-only allowlist (combined short flags are not parsed)`);
    else if (endpoint === null) endpoint = a;
    else return no("unexpected extra argument");
  }
  if (endpoint === null) return no("an endpoint is required");
  if (/[%$`]/.test(endpoint)) return no("endpoints with encoding or expansions cannot be checked");
  const graphql = endpoint === "graphql";
  if (method !== null && method.toUpperCase() !== "GET" && !graphql) return no(`method ${method} is not allowed (reads only)`);
  if (fieldValues.length && method === null && !graphql)
    return no("fields make gh api send a POST; pass -X GET or use a dedicated gh command");
  for (const v of fieldValues) {
    if (API_FORBIDDEN.test(v) || /mutation/i.test(v)) return no("GraphQL mutations and merge/protection operations are off limits");
    if (graphql && (/[$`]/.test(v) || /(^|=)@/.test(v)))
      return no("GraphQL fields must be literal (no expansions or @file)");
  }
  return ALLOW;
}

function checkGh(args, ctx, viaXargs) {
  let i = 0;
  let repo = null;
  let unknownLead = false;
  for (; i < args.length && args[i].startsWith("-"); ) {
    const a = args[i];
    if (a === "-R" || a === "--repo") {
      repo = args[i + 1] ?? "";
      i += 2;
    } else if (a.startsWith("--repo=")) {
      repo = a.slice(7);
      i++;
    } else {
      unknownLead = true;
      i++;
    }
  }
  const sub = args[i];
  if (sub === "alias") return deny("`gh alias` could rewrite `gh pr merge` and is blocked.");
  if (unknownLead && args.includes("api"))
    return deny("gh api with unrecognised leading flags cannot be checked and is blocked.");
  if (sub === "api") return checkGhApi(args.slice(i + 1));
  const rest = args.slice(i + 1);
  if (sub === "pr" && rest.includes("merge")) {
    if (unknownLead || rest[0] !== "merge")
      return deny(`gh pr merge blocked: put only -R/--repo before \`pr merge\`. ${MERGE_HINT}`);
    return checkGhMerge(rest.slice(1), repo, ctx, viaXargs);
  }
  if (unknownLead && args.includes("pr") && args.includes("merge"))
    return deny("gh pr merge with unrecognised leading flags cannot be checked and is blocked.");
  return ALLOW;
}

function checkSupabase(args) {
  const pos = args.filter((a) => !a.startsWith("-"));
  const remote = args.some(
    (a) => (a === "--linked" || a.startsWith("--linked=") ? a !== "--linked=false" : false) || a === "--db-url" || a.startsWith("--db-url="),
  );
  const db = pos.indexOf("db");
  if (db !== -1 && pos.slice(db + 1).includes("push"))
    return deny("`supabase db push` is blocked. Schema changes go through migrations and `pnpm db:reset`.");
  if (db !== -1 && remote && !pos.slice(db + 1).some((a) => ["dump", "diff", "lint"].includes(a)))
    return deny("`supabase db` changes against a remote database are blocked. Use the local `pnpm db:reset`.");
  const mig = pos.indexOf("migration");
  if (mig !== -1 && remote && !pos.slice(mig + 1).includes("list"))
    return deny("`supabase migration` changes against a remote database are blocked.");
  return ALLOW;
}

function resolveInside(p, ctx, allowRoot = false) {
  let q = expandHome(p, ctx.home);
  if (/\$|`|\{[^}]*,/.test(q)) return false; // unknown variable / brace expansion
  if (q === "~" || q.startsWith("~/")) q = ctx.home + q.slice(1);
  else if (q.startsWith("~")) return false; // ~user
  if (!ctx.cwd && !path.isAbsolute(q)) return false; // cwd unknown after an unresolvable cd
  const abs = ctx.realpath(path.resolve(ctx.cwd ?? ctx.root, q));
  let inside = false;
  for (const r of ctx.roots) {
    const root = ctx.realpath(r);
    if (abs === root) {
      if (allowRoot) inside = true; // rm refuses a root itself; find may walk it
    } else if (abs.startsWith(root + path.sep)) inside = true;
  }
  return inside;
}

function checkRm(args, ctx, viaXargs) {
  let recursive = false;
  const paths = [];
  let end = false;
  for (const a of args) {
    if (!end && a === "--") end = true;
    else if (!end && a.startsWith("--")) {
      if (a.length >= 5 && "--recursive".startsWith(a)) recursive = true;
    } else if (!end && a.startsWith("-") && a.length > 1) {
      if (/[rR]/.test(a)) recursive = true;
    } else paths.push(a);
  }
  if (!recursive) return ALLOW;
  if (viaXargs) return deny("Recursive rm fed by xargs has unknown targets and is blocked.");
  for (const p of paths) {
    if (!resolveInside(p, ctx))
      return deny(`Recursive rm outside the repo root is blocked (${p}). Allowed roots: ${ctx.roots.join(", ")}`);
  }
  return ALLOW;
}

/**
 * `git rm -r <pathspec>`: pathspecs resolve against the directory git runs in, which `-C <dir>`
 * (repeatable, relative ones chain) moves. `--git-dir`, `--work-tree`, GIT_DIR and GIT_WORK_TREE
 * make it unknown (fail closed). Returns null when `args` is not a `rm` subcommand.
 * @returns {{subIdx: number, result: {block: boolean, reason?: string}} | null}
 */
function checkGitRm(args, ctx, viaXargs, envOverride) {
  let unknown = !!envOverride || !!ctx.gitCfg; // sticky: -C must not clear it
  let dir = ctx.cwd;
  let i = 0;
  for (; i < args.length && args[i].startsWith("-"); i++) {
    const a = args[i];
    if (a === "-C") {
      const v = args[++i];
      if (v === undefined) return null;
      const t = expandHome(v, ctx.home);
      if (/\$|`/.test(t) || /^~/.test(t)) dir = null;
      else if (path.isAbsolute(t)) dir = path.resolve(t);
      else dir = dir === null ? null : path.resolve(dir, t);
    } else if (a === "--git-dir" || a === "--work-tree" || a.startsWith("--git-dir=") || a.startsWith("--work-tree=")) {
      unknown = true;
      if (a === "--git-dir" || a === "--work-tree") i++;
    } else if (GIT_VALUE_OPTS.has(a)) {
      if (/core\.worktree/i.test(args[i + 1] ?? "")) unknown = true;
      i++;
    }
  }
  if (args[i] !== "rm") return null;
  const rest = args.slice(i + 1);
  const result = rest.some((a) => a.startsWith(":"))
    ? deny("git rm with pathspec magic (:...) cannot be analysed and is blocked.")
    : checkRm(rest, { ...ctx, cwd: unknown ? null : dir }, viaXargs);
  return { subIdx: i, result };
}

const FIND_FLAGS = new Set(["-H", "-L", "-P", "-E", "-X", "-d", "-s", "-x", "-follow"]);

function checkFind(args, ctx) {
  const paths = [];
  let follow = false;
  for (let i = 0; i < args.length; ) {
    const a = args[i];
    if (a === "--") i++;
    else if (FIND_FLAGS.has(a)) {
      if (a === "-L" || a === "-follow") follow = true;
      i++;
    } else if (a === "-f" && args[i + 1] !== undefined) {
      paths.push(args[i + 1]);
      i += 2;
    } else if (a === "-D") i += 2;
    else if (/^-O\d*$/.test(a)) i++;
    else if (a.startsWith("-") || a === "(" || a === "!") break;
    else {
      paths.push(a);
      i++;
    }
  }
  const del = args.includes("-delete");
  const execRm =
    args.some((a) => ["-exec", "-execdir", "-ok", "-okdir"].includes(a)) && args.some((a) => base(a) === "rm");
  if (!del && !execRm) return ALLOW;
  if (follow) return deny("find -L with -delete/-exec rm follows symlinks out of the repo and is blocked.");
  const outside = (paths.length ? paths : ["."]).find((p) => !resolveInside(p, ctx, true));
  return outside ? deny(`find with -delete/-exec rm outside the repo root is blocked (${outside}).`) : ALLOW;
}

function applyCd(tokens, ctx) {
  // tokens[0] is cd/pushd. Options -L -P -e -@ and `--` are harmless; any other option
  // makes the resulting directory unknown.
  let k = 1;
  for (; k < tokens.length; k++) {
    const a = tokens[k];
    if (a === "--") {
      k++;
      break;
    }
    if (["-L", "-P", "-e", "-@"].includes(a)) continue;
    if (a === "-" || !a.startsWith("-")) break;
    ctx.cwd = null;
    return;
  }
  const target = tokens[k];
  let t = target === undefined ? "" : expandHome(target, ctx.home);
  // unknown: no operand, `cd -`, `cd +N` (zsh dir stack), zsh `cd old new`, unknown variables
  if (!target || target === "-" || /^\+\d+$/.test(target) || tokens.length > k + 1 || /\$|`/.test(t) || /^~[^/]/.test(t)) {
    ctx.cwd = null;
    return;
  }
  if (t === "~" || t.startsWith("~/")) t = ctx.home + t.slice(1);
  if (!ctx.cwd && !path.isAbsolute(t)) return;
  ctx.cwd = path.resolve(ctx.cwd ?? ctx.root, t);
}

const LEADING = new Set(["if", "then", "elif", "else", "do", "while", "until", "!", "{", "time", "builtin", "command", "noglob", "nocorrect", "-"]);

function checkSegment(tokens, ctx, depth) {
  if (tokens.some((t) => /^GIT_CONFIG(_[A-Z0-9_]*)?=/.test(t))) ctx.gitCfg = true;
  // Any gh env override that can retarget the repo/host/credentials (sticky, like gitCfg).
  if (
    tokens.some(
      (t) =>
        /^(GH_(HOST|TOKEN|ENTERPRISE_TOKEN|CONFIG_DIR|REPO)|GITHUB_(TOKEN|ENTERPRISE_TOKEN))=/.test(t),
    )
  )
    ctx.ghEnv = true;
  // Skip reserved words, `NAME=value` assignments and builtin/command to find the real command.
  let s0 = 0;
  while (s0 < tokens.length && (LEADING.has(tokens[s0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[s0]))) {
    if (/^CDPATH=/.test(tokens[s0])) ctx.cwd = null; // CDPATH changes where `cd` lands
    s0++;
  }
  const cmd0 = base(tokens[s0] ?? "");
  if (cmd0 === "popd") ctx.cwd = null;
  else if (cmd0 === "cd" || cmd0 === "pushd") applyCd(tokens.slice(s0), ctx);
  else if (["export", "declare", "typeset", "readonly"].includes(cmd0) && tokens.some((t) => /^CDPATH\b/.test(t)))
    ctx.cwd = null;
  if (ctx.fnSeen) ctx.cwd = null; // a function may have changed directory
  // The command word may hide behind wrappers with option values (timeout 5, nice -n 5,
  // env -u X, sudo -u root, xargs -I{}), so inspect every token position.
  const gitEnv = tokens.some((t) => /^GIT_(DIR|WORK_TREE)=/.test(t));
  let skipRm = -1;
  for (let i = 0; i < tokens.length; i++) {
    const name = base(tokens[i]);
    const args = tokens.slice(i + 1);
    let r = ALLOW;
    if (i === skipRm) continue; // already checked as `git [-C dir] rm`
    const viaXargs = tokens.slice(0, i).some((t) => base(t) === "xargs");
    if (name === "git") {
      r = checkGitPush(args, ctx, viaXargs);
      if (!r.block) {
        const g = checkGitRm(args, ctx, viaXargs, gitEnv);
        if (g) {
          skipRm = i + 1 + g.subIdx;
          r = g.result;
        }
      }
    }
    else if (/^supabase(@.*)?$/.test(name)) r = checkSupabase(args);
    else if (name === "gh") r = checkGh(args, ctx, viaXargs);
    else if (name === "rm") r = checkRm(args, ctx, viaXargs);
    else if (name === "find") r = checkFind(args, ctx);
    else if (depth < 5 && name === "eval") r = decide(args.join(" "), ctx, depth + 1, true);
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

function decide(command, ctx, depth, share = false) {
  const local = share ? ctx : { ...ctx }; // eval runs in the current shell, so cd persists
  // A function body may `cd` later, out of sight: treat the directory as unknown.
  if (/(^|[;&|\s])function\s|[\w-]\s*\(\s*\)/.test(command)) {
    local.fnSeen = true;
    local.cwd = null;
  } // cd tracking must not leak out of nested evaluations
  for (const seg of tokenize(command)) {
    const r = checkSegment(seg, local, depth);
    if (r.block) return r;
  }
  const subs = substitutions(command);
  if (subs.length && depth >= 8) return deny("Command substitutions nested too deeply to analyse.");
  for (const sub of subs) {
    const r = decide(sub, local, depth + 1);
    if (r.block) return r;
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
 * @param {{root: string, roots?: string[], cwd?: string, home?: string, getBranch?: (dir:string)=>string, realpath?: (p:string)=>string}} opts
 * @returns {{block: boolean, reason?: string}}
 */
export function decideBash(command, opts) {
  const ctx = {
    root: opts.root,
    roots: opts.roots?.length ? opts.roots : [opts.root],
    cwd: opts.cwd === null ? null : (opts.cwd ?? opts.root), // null = unknown, fail closed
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
    result = decideBash(command, { root, roots: listRoots(root), cwd: typeof input.cwd === "string" && path.isAbsolute(input.cwd) ? input.cwd : null });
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
