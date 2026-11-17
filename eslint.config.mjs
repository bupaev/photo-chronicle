import { builtinModules } from "node:module";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import astro from "eslint-plugin-astro";

const nodeBuiltins = builtinModules.flatMap((name) => [name, `node:${name}`]);
const nodeBuiltinPaths = nodeBuiltins.map((name) => ({
  name,
  message: "Node built-ins belong to src/lib/build, the pipeline and the tooling.",
}));

const aboveLib = [
  {
    group: ["@/scripts", "@/scripts/**", "**/scripts/**"],
    message: "src/lib is logic without DOM: it must not import browser modules.",
  },
  {
    group: ["@/components", "@/components/**", "**/components/**"],
    message: "src/lib must not import components.",
  },
  {
    group: ["@/pages", "@/pages/**", "**/pages/**", "@/layouts", "@/layouts/**", "**/layouts/**"],
    message: "src/lib must not import pages or layouts.",
  },
];

/** Import boundaries (docs/architecture.md): who may import whom. */
const boundaries = [
  {
    // Pure logic: runs in the browser, the build and the pipeline alike.
    files: ["src/lib/**/*.ts"],
    ignores: ["src/lib/build/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: nodeBuiltinPaths,
          patterns: [
            ...aboveLib,
            { group: ["astro:*"], message: "Only src/lib/build may use Astro modules." },
            { group: ["node:*"], message: "Only src/lib/build may use Node built-ins." },
          ],
        },
      ],
    },
  },
  {
    // Build-only code: Node and `astro:content` are fine here.
    files: ["src/lib/build/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: aboveLib }] },
  },
  {
    // Browser modules: no build code, no Node, no components, no pipeline.
    files: ["src/scripts/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: nodeBuiltinPaths,
          patterns: [
            {
              group: ["@/lib/build", "@/lib/build/**", "**/lib/build/**"],
              message: "Browser modules must not import build-only code.",
            },
            { group: ["@/components", "@/components/**", "**/components/**"], message: "Scripts must not import components." },
            { group: ["@/pages", "@/pages/**", "**/pages/**"], message: "Scripts must not import pages." },
            { group: ["**/pipeline/**"], message: "Scripts must not import the pipeline." },
            { group: ["node:*"], message: "Scripts run in the browser." },
          ],
        },
      ],
    },
  },
  {
    // The pipeline shares only the schema and the media spec with the site.
    files: ["pipeline/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: String.raw`^@/|^(?:\.\.?/)+src/(?!lib/(?:schema|media-spec)(?:\.ts)?$)`,
              message:
                "The pipeline may import only src/lib/schema.ts and src/lib/media-spec.ts from the site.",
            },
          ],
        },
      ],
    },
  },
];

export default defineConfig([
  globalIgnores(["dist/**", ".dist-e2e/**", ".astro/**", ".chronicle/**", ".chronicle-e2e/**", "e2e/.content/**", "node_modules/**",
    "playwright-report/**",
    "test-results/**",
    "blob-report/**",
  ]),
  ...tseslint.configs.recommended,
  ...astro.configs.recommended,
  {
    // Type-checked rules: promises that are neither awaited nor handled hide failures.
    files: ["{src,pipeline,integrations,scripts,e2e,tests}/**/*.ts"],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
  ...boundaries,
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
