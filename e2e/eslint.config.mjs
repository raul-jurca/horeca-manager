import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";

export default defineConfig([
  ...tseslint.configs.recommended,
  prettier,
  {
    // Spec 007 AC 13: `test` comes from ./support/test, which gives every test its own x-real-ip. A spec that imports it
    // from Playwright shares the `unknown` rate-limit bucket with every other test. The setup and teardown projects
    // make no rate-limited request.
    ignores: ["*.setup.ts", "*.teardown.ts", "sample-floor-guard.spec.ts", "support/test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              importNames: ["test"],
              message: "Import `test` from ./support/test (a per-test x-real-ip, spec 007 AC 13).",
            },
          ],
        },
      ],
    },
  },
  globalIgnores(["node_modules/**"]),
]);
