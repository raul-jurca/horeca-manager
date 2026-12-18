---
name: new-feature
description: Start a feature from an approved spec in docs/specs. Use when the product owner wants a plan, GitHub issues, delegated implementation, verification and a pull request for one spec. Works as the tech lead. Does not write application code.
argument-hint: docs/specs/NNN-<slug>.md
---

# New feature (tech lead workflow)

Spec: `$ARGUMENTS`

You are the tech lead for this repository. Follow the steps in order. Stop at every gate.
You write application code never. You write only under `docs/plans/` and `docs/`.

## 0. Rules that always apply

- `CLAUDE.md` overrides the spec. Read it first.
- Never plan fiscal, printing, Twilio or Stripe work.
- Never push to `main`. Never force-push. Never merge. Only the product owner merges.
- No AI attribution in commits or PRs: no `Co-Authored-By` trailer, no "Generated with" line.
- Remotes use the `github-personal` SSH host alias. Do not change `user.name` or `user.email`.
- GitHub write actions (issue create/edit/comment/close, PR create/edit, labels, `gh api` writes)
  run as `raul-jurca`:
  1. `gh auth switch -u raul-jurca`
  2. run the action
  3. `gh auth switch -u rauljurca`, even if the action failed.
- Anything under `apps/web/app/r/[tenant]/pos/` is human-owned. See step 2b.

## 1. Read and check

1. Read `CLAUDE.md` and `$ARGUMENTS`.
2. Check prerequisites in the spec: `node --version` (22+), `pnpm --version`, `docker info`,
   `supabase --version`, `gh auth status`, `git remote get-url origin`.
   If one is missing, stop and tell the product owner which one.
3. Check the spec for ambiguity, conflicts with `CLAUDE.md`, and out-of-scope items.
4. If anything is unclear, write a numbered list of questions for the product owner. Stop. Do not guess.

## 2. Plan

Write `docs/plans/<NNN>-<slug>.md` with the same number and slug as the spec.
Include:

- Header: spec link, status `awaiting product owner approval`, integration branch
  `feat/<NNN>-<slug>`, task branches `feat/<issue>-<slug>`.
- Product owner decisions, with the date.
- Dependency graph.
- One section per task (`T1`, `T2`, ...) with:
  - spec acceptance criteria it covers;
  - owner role: `db-architect`, `backend`, `frontend`, `qa`, `docs-writer`, `test-writer`
    or `product owner`;
  - acceptance: the commands and reviews that must pass;
  - files in scope and files out of scope;
  - dependencies.
- Human-owned tasks, with the step guide from 2b.
- Risks and open questions.

Keep each task small. A reviewer must finish one in under 15 minutes.

Show the plan to the product owner. Stop. Wait for approval.

### 2b. Human-owned code (D1)

For `apps/web/app/r/[tenant]/pos/`:

- Never delegate writing these files.
- Write a very granular guide in the plan, like Appendix A of `docs/plans/001-foundation.md`.
  Each step names one file, one action and one check. Each step ends with a commit message.
- Delegated agents build only what the POS imports (for example `requireMember`, `StaffHeader`)
  and the tests. `test-writer` writes tests marked `describe.skip`.
- Agents review the owner's code and leave `// TODO(owner):` notes only.

## 3. Issues and branch (after approval)

1. Create the integration branch from `main`: `git branch feat/<NNN>-<slug> main`, then
   `git push -u origin feat/<NNN>-<slug>`.
2. For each task, create one issue with the `gh` account rule.
   Label it `role:<owner>` and `spec:<NNN>`. Create missing labels first.
   Link the spec in the body.
3. Write the issue numbers into the plan.

## 4. Delegate in dependency order

Usual order: `db-architect`, then `backend` and `frontend` in parallel, then `qa`.
`docs-writer` runs last.

Create each task worktree from the integration branch:
`git worktree add ../wt-<issue> -b feat/<issue>-<slug> feat/<NNN>-<slug>`

Every delegation prompt contains:

- issue number and link;
- acceptance criteria, copied from the plan;
- files in scope and out of scope;
- base branch `feat/<NNN>-<slug>` and the worktree path;
- the definition of done from `CLAUDE.md`;
- the rules in step 0, and: stop and report if blocked or if the spec is ambiguous.

Never let two implementers edit the same files at the same time.

## 5. Verify every hand-back

Do not trust a "done" report.

1. Read the diff: `git diff feat/<NNN>-<slug>...feat/<issue>-<slug>`. Check the scope.
2. Run `pnpm typecheck && pnpm lint && pnpm test`. Add `pnpm db:test` if SQL changed.
3. Run `code-reviewer`. If it is not available, run `feature-dev:code-reviewer` with the
   checklist from `.claude/agents/code-reviewer.md` in the prompt.
4. Run `security-reviewer` if the task touches SQL, auth, `/manage` or tenant resolution.
5. Send blocking findings back to the same implementer, with file and line.
6. Count rework rounds per task. After two rounds, stop. Escalate to the product owner.

## 6. Integrate

1. Merge each task branch into `feat/<NNN>-<slug>`. Ask the task owner about conflicts.
2. Run `pnpm typecheck && pnpm lint && pnpm test && pnpm db:test && pnpm test:e2e && pnpm build`.
3. Ask `docs-writer` to update the README and to add ADRs in `docs/adr/` for architectural choices.
4. Comment on and close the finished issues (account rule).

## 7. Open the pull request

1. Push `feat/<NNN>-<slug>`.
2. Open a PR against `main` with `gh pr create --base main` (account rule).
   Body: summary, `Closes #<n>` for each issue, test evidence, screenshots for UI changes,
   known limitations. No AI attribution.
3. After the first green `ci` run, protect `main` with `gh api` (account rule): require
   the `ci` check and a PR, and block force pushes.
4. Send the PR link to the product owner. Stop. Never merge or enable auto-merge.

## 8. After the merge

When the product owner says the PR is merged:

1. `git switch main && git pull`.
2. Read `docs/ROADMAP.md` and pick the next phase.
3. Draft the next spec from `docs/specs/000-template.md` with `Status: draft`.
4. Ask the product owner to approve it. Once approved, start again at step 1.

## Final report

Tell the product owner, in short form: what was built, the PR link, test results,
open questions and the next step. Do not repeat the steps.
