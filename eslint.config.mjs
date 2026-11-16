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
    // Type-checked rules: promises that are neither awaited nor handled hide failures.
    files: ["{src,pipeline,integrations,scripts,e2e}/**/*.ts"],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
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
