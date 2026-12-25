# Contributing

The project's working rules are in [CLAUDE.md](CLAUDE.md). This file records the merge rule that
applies since CI stopped running on pull requests.

## Merging

Since 2026-12-25 (owner decision), CI runs only on pushes to `main`, not on pull requests. Docs-only
merges (`docs/**`, `*.md`) don't run it. Nothing checks a pull request before it merges, so:

1. **Before merging, run locally what the change touches:**
   - `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm format:check`, always;
   - the affected pgTAP files (`pnpm db:test`) when SQL changed;
   - the affected Playwright specs, desktop and tablet, in CI mode:

     ```
     export SUPABASE_SERVICE_ROLE_KEY=$(pnpm exec supabase status -o env | grep -E '^SERVICE_ROLE_KEY=' | cut -d= -f2- | tr -d '"')
     CI=1 E2E_PORT=<port> NEXT_PUBLIC_SITE_URL=http://localhost:<port> REAUTH_TOKEN_SECRET=<the value in .github/workflows/ci.yml> pnpm test:e2e <spec files>
     ```

   List what ran, and its result, in the pull request.

2. **Bring the branch up to date with `main`** before those runs, so they test what will land.
3. **After every merge, watch the `main` CI run.** If `main` goes red, fixing it comes before the next
   merge.
