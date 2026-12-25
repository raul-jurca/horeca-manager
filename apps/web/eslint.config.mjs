import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  // Layering (issue 202): components render props. Data access and server-only code live in pages and loaders.
  {
    files: ["components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/lib/supabase", "**/lib/supabase/*"],
              message:
                "Components do not query Supabase. Load data in the page or loader and pass it as props.",
            },
            {
              group: ["**/lib/manage", "**/lib/manage/*"],
              allowTypeImports: true,
              message:
                "Components may only import types from lib/manage (use `import type`). Pass values as props.",
            },
          ],
          paths: [
            {
              name: "server-only",
              message: "Components must not import server-only modules.",
            },
          ],
        },
      ],
    },
  },
  // Tests may import values from lib/manage to build fixtures; Supabase and server-only stay forbidden.
  {
    files: ["components/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/lib/supabase", "**/lib/supabase/*"],
              message: "Components do not query Supabase.",
            },
          ],
          paths: [
            { name: "server-only", message: "Components must not import server-only modules." },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
