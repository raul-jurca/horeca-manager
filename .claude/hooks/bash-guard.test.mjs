import { test } from "node:test";
import assert from "node:assert/strict";
import { decideBash } from "./bash-guard.mjs";

const ROOT = "/work/repo";
const HOME = "/home/me";
const mk = (branch = "feat/x", cwd = ROOT) => ({
  root: ROOT,
  cwd,
  home: HOME,
  getBranch: () => branch,
  realpath: (p) => p,
});
const blocked = (cmd, o = mk()) => {
  const r = decideBash(cmd, o);
  assert.equal(r.block, true, `expected BLOCK: ${cmd}`);
  assert.ok(r.reason, "block must carry a reason");
};
const allowed = (cmd, o = mk()) =>
  assert.equal(decideBash(cmd, o).block, false, `expected ALLOW: ${cmd}`);

test("git push to main is blocked", () => {
  for (const c of [
    "git push origin main",
    "git push origin HEAD:main",
    "git push origin x:main",
    "git push origin feat/x:refs/heads/main",
    "git push -u origin main",
    "git push --set-upstream origin main",
    "git -C . push origin main",
    "git -c core.x=1 push origin main",
    "/usr/bin/git push origin main",
    "git push origin :main",
    "git push --all",
    "git push --mirror origin",
    "git push origin feat/x main",
    "git push --signed origin main",
    "git push --branches",
    "git push --mir origin",
    "git -c remote.origin.push=refs/heads/f:refs/heads/main push origin",
    "git push origin $B",
    "git push origin HEAD:${BR}",
    "git push origin $'main'",
    "timeout 60 git push origin main",
    "nice -n 5 git push origin main",
    "env -u FOO git push origin main",
    "env -S 'git push origin main'",
  ])
    blocked(c);
});

test("bare push / HEAD push while on main is blocked", () => {
  blocked("git push", mk("main"));
  blocked("git push origin", mk("main"));
  blocked("git push origin HEAD", mk("main"));
  blocked("git push -u origin HEAD", mk("main"));
  blocked("git push origin HEAD 2>&1", mk("main"));
  blocked("git push -u origin HEAD 2>&1 | tail -5", mk("main"));
  blocked("git push origin 2>/dev/null", mk("main"));
  blocked("git push > /tmp/log", mk("main"));
  blocked("git push", mk(""));
  allowed("git push origin HEAD 2>&1", mk("feat/x"));
  allowed("git push origin feat/x > /tmp/log 2>&1");
});

test("feature branch pushes are allowed", () => {
  allowed("git push");
  allowed("git push origin feat/x");
  allowed("git push -u origin feat/1-x");
  allowed("git push origin HEAD");
  allowed("git push origin feat/x:feat/y");
  allowed("git push origin feat/main-menu");
  allowed("git push origin my-main");
  allowed("git push origin feat/x", mk("main"));
  allowed("git push --tags origin");
});

test("force pushes are blocked", () => {
  for (const c of [
    "git push --force origin feat/x",
    "git push origin feat/x --force",
    "git push -f origin feat/x",
    "git push -uf origin feat/x",
    "git push --force-with-lease origin feat/x",
    "git push --force-with-lease=feat/x origin feat/x",
    "git push --force-if-includes origin feat/x",
    "git push origin +feat/x",
    "git push origin +HEAD:feat/x",
    "git push --force-w origin feat/x",
    "git push --forc origin feat/x",
  ])
    blocked(c);
});

test("chained commands are inspected", () => {
  blocked("echo hi && git push origin main");
  blocked("git status; git push --force");
  blocked("git fetch | cat; git push origin main");
  blocked("true || git push origin main");
  blocked("(git push origin main)");
  blocked("cd x &&\n git push origin main");
  blocked("FOO=1 git push origin main");
  blocked("sudo git push -f");
  blocked('bash -c "git push origin main"');
  blocked("sh -c 'ls && git push --force'");
  blocked("eval 'git push origin main'");
  blocked("echo $(git push origin main)");
  blocked("echo `git push -f`");
  allowed("echo main && git push origin HEAD");
  allowed("git push origin feat/x && echo main");
  allowed('git commit -m "git push origin main"');
  allowed("echo 'git push --force'");
  allowed("git log --oneline | head");
});

test("supabase db push is blocked", () => {
  blocked("supabase db push");
  blocked("supabase db push --linked");
  blocked("npx supabase@latest db push");
  blocked("pnpm supabase --workdir . db push");
  blocked("supabase --debug db push");
  blocked("npx supabase db push");
  blocked("pnpm exec supabase db push");
  blocked("pnpm dlx supabase db push");
  blocked("echo a && supabase db push");
  allowed("supabase db reset");
  allowed("supabase db diff");
  allowed("supabase test db");
  allowed("pnpm db:reset");
});

test("rm -rf outside the repo is blocked", () => {
  for (const c of [
    "rm -rf /",
    "rm -rf /*",
    "rm -rf /tmp/x",
    "rm -fr /tmp/x",
    "rm -r -f /tmp/x",
    "rm -rf ~",
    "rm -rf ~/projects",
    "rm -rf $HOME",
    "rm -rf ${HOME}/x",
    'rm -rf "$HOME"',
    "rm -rf ..",
    "rm -rf ../other",
    "rm -rf ./../other",
    "rm -rf node_modules/../../other",
    "rm -rf /work/repo-other",
    "rm -rf /work",
    "rm -rf ./node_modules /tmp/x",
    "rm --recursive --force /tmp/x",
    "rm -Rf /tmp/x",
    "rm -rf -- /tmp/x",
    "rm -rf $SOMEVAR/x",
    "rm -rf $(echo /)",
    "sudo rm -rf /var",
    "echo ok && rm -rf /tmp/x",
    "rm -rf .",
    "rm -rf /work/repo",
    "find /tmp -delete",
    "find / -name x -exec rm -rf {} ;",
    "find .. -name x -delete",
    "ls | xargs rm -rf",
    "bash -c 'rm -rf /tmp/x'",
    "rm -r /tmp/x",
    "timeout 5 rm -rf /tmp/x",
    "xargs -n 1 rm -rf < list",
    "xargs -I{} rm -rf {} < list",
    "sudo -u root rm -rf /var/x",
    "rm -rf {/tmp/x,}",
    "rm -rf {../other,}",
    "cd .. && rm -rf wt-13",
    "cd / && rm -rf tmp/x",
    "cd $SOMEWHERE && rm -rf x",
    "cd - && rm -rf x",
    "find . -exec sh -c 'rm -rf /tmp/x' ;",
  ])
    blocked(c);
  blocked("rm -rf ../x", { ...mk(), cwd: "/work" });
  blocked("rm -rf ../../..", { ...mk(), cwd: "/work/repo/apps/web" });
});

test("cd changes the directory used for later segments", () => {
  blocked("cd /work/main-checkout && git push", { ...mk("main") });
  allowed("cd apps/web && rm -rf .next");
  allowed("cd /work/repo && rm -rf node_modules");
  blocked("cd .. && rm -rf other");
  allowed("cd .. && rm -rf repo/node_modules");
});

test("rm inside the repo and non-recursive rm are allowed", () => {
  for (const c of [
    "rm -rf ./node_modules",
    "rm -rf node_modules",
    "rm -rf node_modules .next .turbo",
    "rm -rf apps/web/.next",
    "rm -rf /work/repo/apps/web/.next",
    "rm -rf ./a/../b",
    "rm file.txt",
    "rm -f /tmp/x",
    "rm /tmp/x",
    "rm -rf 'dir with space'",
    "rm -rf ./*",
    "find . -name '*.log' -delete",
    "find apps -name x -exec rm -rf {} ;",
    "git status",
    "pnpm install && pnpm test",
    "ls -la",
    "",
  ])
    allowed(c);
  allowed("rm -rf ../node_modules", { ...mk(), cwd: "/work/repo/apps/web" });
  allowed("rm -rf $HOME/../../work/repo/x");
});

test("symlinks are resolved via realpath", () => {
  const o = { ...mk(), realpath: (p) => (p === "/work/repo/link" ? "/etc" : p) };
  blocked("rm -rf link", o);
  blocked("rm -rf link/sub", { ...o, realpath: (p) => p.replace("/work/repo/link", "/etc") });
});
