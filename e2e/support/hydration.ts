import { expect, type Page } from "@playwright/test";

/**
 * What a hydration problem looks like in the browser console. Development builds print the full warning
 * ("A tree hydrated but some attributes of the server rendered HTML didn't match the client properties",
 * "Hydration failed because ..."). A production build (CI) prints only minified React errors for the
 * cases it detects: #418 (text), #419 (Suspense), #422/#423 (fell back to client rendering), #425 (text).
 * It does not report attribute mismatches at all, so the attribute warning is only caught on a dev server.
 */
const HYDRATION =
  /hydrat|server rendered HTML didn't match|Minified React error #(418|419|422|423|425)\b/i;

/**
 * Start recording hydration warnings on `page` (call it before the first `goto`). Returns a function that
 * fails the test when any console message or uncaught error looked like one. Call that function after the
 * page has hydrated, e.g. once a client-rendered element is visible.
 */
export function watchHydration(page: Page): () => void {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") {
      if (HYDRATION.test(m.text())) seen.push(`${m.type()}: ${m.text()}`);
    }
  });
  page.on("pageerror", (e) => {
    if (HYDRATION.test(e.message)) seen.push(`pageerror: ${e.message}`);
  });
  return () => expect(seen, "hydration warnings in the browser console").toEqual([]);
}
