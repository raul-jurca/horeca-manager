# Contributing

The project's working rules are in [CLAUDE.md](CLAUDE.md). This file records the merge rule that
applies since CI stopped running on pull requests.

## Merging

Since 2026-12-25 (owner decision), CI does not run on pull requests or on merges to `main`. The
full suite runs only by hand (`workflow_dispatch`: Actions > CI > Run workflow). Nothing checks a
pull request automatically, so:

1. **Bring the branch up to date with `main`** first, so the checks test what will land.
2. **Before merging, run locally what the change touches:**
   - `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm format:check`, always;
   - the affected pgTAP files (`pnpm db:test`) when SQL changed;
   - the affected Playwright specs, desktop and tablet, in CI mode:

     ```
     export SUPABASE_SERVICE_ROLE_KEY=$(pnpm exec supabase status -o env | grep -E '^SERVICE_ROLE_KEY=' | cut -d= -f2- | tr -d '"')
     CI=1 E2E_PORT=<port> NEXT_PUBLIC_SITE_URL=http://localhost:<port> REAUTH_TOKEN_SECRET=<the value in .github/workflows/ci.yml> pnpm test:e2e <spec files>
     ```

   List what ran, and its result, in the pull request.

3. **At the end of each phase,** run the full suite once, locally or by dispatching the workflow:
   format, lint, typecheck, unit, build, `pnpm db:test` and the whole Playwright suite. Fix
   anything red before the next phase starts.
