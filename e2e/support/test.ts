/**
 * `test` with one addition: every test sends its own `x-real-ip` (spec 007 AC 13). The app's rate limits
 * (`apps/web/lib/rate-limit`) key on the client address, so without this every test of a run would share one bucket
 * (`unknown`) and a few dozen sign-ins would trip the limits. Each test draws one address from 198.51.100.0/24 (a
 * documentation range, RFC 5737). The header goes on every request of every context the test opens: `page`,
 * `request` and `browser.newContext()` all inherit the `extraHTTPHeaders` option.
 *
 * Import `test` from here instead of `@playwright/test` (`expect` and the types still come from there). A spec that
 * needs a chosen address (`rate-limits.spec.ts`) passes its own `extraHTTPHeaders` to the context it creates.
 *
 * The per-email and per-user limits (10 sign-ins in 15 minutes for one address) do not depend on the IP, and the
 * fixture accounts sign in many times per run, so an automatic fixture clears those counters before each test
 * (`clearAccountLimits`).
 */
import { test as base } from "@playwright/test";
import { clearAccountLimits } from "./rate-limits";

/** A random host of 198.51.100.0/24, avoiding the network and broadcast addresses. */
export function randomTestIp(): string {
  return `198.51.100.${1 + Math.floor(Math.random() * 254)}`;
}

export const test = base.extend<{ accountLimitsCleared: void }>({
  accountLimitsCleared: [
    async ({}, use) => {
      clearAccountLimits();
      await use();
    },
    { auto: true },
  ],
  extraHTTPHeaders: async ({}, use) => {
    await use({ "x-real-ip": randomTestIp() });
  },
});
