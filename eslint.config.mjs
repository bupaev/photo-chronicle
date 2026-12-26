import { builtinModules } from "node:module";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import astro from "eslint-plugin-astro";

const nodeBuiltins = builtinModules.flatMap((name) => [name, `node:${name}`]);
const nodeBuiltinPaths = nodeBuiltins.map((name) => ({
  name,
  message: "Node built-ins belong to src/lib/build, the pipeline and the tooling.",
}));

/**
 * `no-restricted-imports` sees only static imports. This local rule applies the same kind of
 * boundary to a dynamic `import("...")` with a literal specifier: each option is a regular
 * expression for the specifier and the message to report.
 */
const localRules = {
  rules: {
    "no-restricted-dynamic-import": {
      meta: {
        type: "problem",
        schema: [
          {
            type: "array",
            items: {
              type: "object",
              properties: { pattern: { type: "string" }, message: { type: "string" } },
              required: ["pattern", "message"],
              additionalProperties: false,
            },
          },
        ],
      },
      create(context) {
        const patterns = (context.options[0] ?? []).map((option) => ({
          regex: new RegExp(option.pattern),
          message: option.message,
        }));
        return {
          ImportExpression(node) {
            const specifier = node.source;
            if (specifier.type !== "Literal" || typeof specifier.value !== "string") return;
            const hit = patterns.find(({ regex }) => regex.test(specifier.value));
            if (hit) context.report({ node, message: hit.message });
          },
        };
      },
    },
  },
};

const buildOnlyMessage = "Browser and pure modules must not import build-only code (src/lib/build).";
/** A specifier that reaches src/lib/build: by alias, or relatively through a `build` folder. */
const buildSpecifier = String.raw`(?:^|/)lib/build(?:/|$)|^\.{1,2}/(?:.*/)?build(?:/|$)`;

/**
 * Globals that exist only in a browser (or only in Node) are not available to pure logic, which
 * also runs at build time. The exceptions are listed in their own block below.
 */
const environmentGlobals = [
  ...["window", "document", "navigator", "localStorage", "sessionStorage", "location", "history"].map(
    (name) => ({ name, message: "src/lib is pure: it must not touch the browser environment." }),
  ),
  ...["Buffer", "process"].map((name) => ({
    name,
    message: "src/lib is pure: it must not touch Node.",
  })),
];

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
            {
              group: ["@/lib/build", "@/lib/build/**", "**/lib/build/**", "./build/**", "../build/**"],
              message: buildOnlyMessage,
            },
          ],
        },
      ],
      "no-restricted-globals": ["error", ...environmentGlobals],
      "local/no-restricted-dynamic-import": [
        "error",
        [
          { pattern: buildSpecifier, message: buildOnlyMessage },
          {
            pattern: String.raw`^@/(?:scripts|components|pages|layouts)(?:/|$)`,
            message: "src/lib must not import browser modules, components, pages or layouts.",
          },
        ],
      ],
    },
  },
  {
    // Tests of pure modules run in Node and may build their input with the build layer.
    files: ["src/lib/**/*.test.ts"],
    ignores: ["src/lib/build/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: nodeBuiltinPaths, patterns: aboveLib }],
      "local/no-restricted-dynamic-import": "off",
    },
  },
  {
    // The only pure modules that touch the environment, each for a stated reason:
    // - boot-script.ts and view-transition-script.ts generate the source of inline scripts; the
    //   `document` and `window` in them are text, not references (listed so that a real one added
    //   later does not trip the rule for no reason).
    // - shortcuts/platform.ts reads `navigator` to tell Apple platforms from the rest; it is the
    //   one place that decides, and it copes with there being no `navigator`.
    files: [
      "src/lib/boot-script.ts",
      "src/lib/view-transition-script.ts",
      "src/lib/shortcuts/platform.ts",
    ],
    rules: { "no-restricted-globals": "off" },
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
      "local/no-restricted-dynamic-import": [
        "error",
        [
          { pattern: buildSpecifier, message: "Browser modules must not import build-only code." },
          {
            pattern: String.raw`^@/(?:components|pages)(?:/|$)|(?:^|/)pipeline/`,
            message: "Scripts must not import components, pages or the pipeline.",
          },
        ],
      ],
    },
  },
  {
    // The pipeline shares only the schema, the media spec and the slugs of URLs with the site.
    files: ["pipeline/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: String.raw`^@/|^(?:\.\.?/)+src/(?!lib/(?:schema|media-spec|slug)(?:\.ts)?$)`,
              message:
                "The pipeline may import only schema.ts, media-spec.ts and slug.ts of src/lib from the site.",
            },
          ],
        },
      ],
      "local/no-restricted-dynamic-import": [
        "error",
        [
          {
            pattern: String.raw`^@/|^(?:\.\.?/)+src/(?!lib/(?:schema|media-spec|slug)(?:\.ts)?$)`,
            message:
              "The pipeline may import only schema.ts, media-spec.ts and slug.ts of src/lib from the site.",
          },
        ],
      ],
    },
  },
];

export default defineConfig([
  globalIgnores(["dist/**", "dist-full/**", ".dist-e2e/**", ".dist-e2e-full/**", "dist-shares/**", ".dist-e2e-shares/**", ".chronicle-private/**", ".chronicle-private-dev/**", ".gate-dev/**", ".astro/**", ".chronicle/**", ".chronicle-e2e/**", "e2e/.content/**", "node_modules/**",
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
  { plugins: { local: localRules } },
  {
    // Every spec takes `test` from the hermetic fixture (e2e/fixtures/test.ts), which blocks
    // requests to non-local origins; the plain Playwright `test` would not.
    files: ["e2e/**/*.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              importNames: ["test"],
              message:
                'Import { test } from "./fixtures/test.ts": it fails a test on a request to a non-local origin.',
            },
          ],
        },
      ],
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
