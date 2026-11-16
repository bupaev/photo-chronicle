import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import astro from "eslint-plugin-astro";

export default defineConfig([
  globalIgnores(["dist/**", ".astro/**", ".chronicle/**", "node_modules/**",
    "playwright-report/**",
    "test-results/**",
    "blob-report/**",
  ]),
  ...tseslint.configs.recommended,
  ...astro.configs.recommended,
  {
    files: ["**/*.{ts,astro}"],
    rules: {
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSEnumDeclaration",
          message: "Use a union of string literals instead of enum.",
        },
      ],
    },
  },
]);
