import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The documentation must not name what does not exist: every `pnpm <script>` is a script in
 * package.json (or a pnpm command), every repo path in backticks exists, and every relative
 * Markdown link resolves.
 */

const ROOT = join(import.meta.dirname, "..");
const DOCS = [
  "README.md",
  "CLAUDE.md",
  ...readdirSync(join(ROOT, "docs"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `docs/${name}`),
];

const packageJson: unknown = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const scripts = new Set(
  typeof packageJson === "object" && packageJson !== null && "scripts" in packageJson
    ? Object.keys(packageJson.scripts as Record<string, string>)
    : [],
);

/** pnpm's own commands that the docs may use. */
const PNPM_COMMANDS = new Set(["install", "exec", "add", "dlx", "run", "update", "remove"]);

/** Generated, gitignored paths the docs may name. */
const GENERATED = new Set(["e2e/.content"]);

const PATH_PREFIX = /^(?:src|pipeline|e2e|docs|tests|scripts|integrations)\//;

function read(file: string): string {
  return readFileSync(join(ROOT, file), "utf8");
}

describe("documentation", () => {
  it("scans the documents", () => {
    expect(DOCS.length).toBeGreaterThanOrEqual(6);
  });

  it("names only pnpm scripts that exist", () => {
    for (const file of DOCS) {
      for (const match of read(file).matchAll(/\bpnpm ([a-z][\w:-]*)/g)) {
        const name = match[1] ?? "";
        expect(scripts.has(name) || PNPM_COMMANDS.has(name), `${file}: pnpm ${name}`).toBe(true);
      }
    }
  });

  it("names only repo paths that exist", () => {
    const missing: string[] = [];
    let checked = 0;
    for (const file of DOCS) {
      for (const match of read(file).matchAll(/`([^`\n]+)`/g)) {
        const raw = (match[1] ?? "").replace(/#.*$/, "").replace(/[.,;:]+$/, "");
        if (!PATH_PREFIX.test(raw) || /[\s*<>{}()|…]/.test(raw)) continue;
        const path = raw.replace(/\/$/, "");
        if (GENERATED.has(path)) continue;
        checked += 1;
        if (!existsSync(join(ROOT, path))) missing.push(`${file}: ${raw}`);
      }
    }
    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(50);
  });

  it("has relative links that resolve", () => {
    for (const file of DOCS) {
      for (const match of read(file).matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = (match[1] ?? "").replace(/#.*$/, "");
        if (target === "" || /^[a-z]+:/.test(target)) continue;
        const path = resolve(ROOT, dirname(file), target);
        expect(existsSync(path), `${file}: ${match[1]}`).toBe(true);
      }
    }
  });
});
