import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The documentation must not name what does not exist: every `pnpm <script>` is a script in
 * package.json (or a pnpm command), every repo path in backticks exists, and every relative
 * Markdown link resolves, including the heading it points to (`file.md#anchor`), with the
 * anchors GitHub makes from headings.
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

const PATH_PREFIX = /^(?:src|pipeline|e2e|docs|tests|scripts|integrations|gate)\//;

function read(file: string): string {
  return readFileSync(join(ROOT, file), "utf8");
}

/** The anchor GitHub gives a heading: formatting dropped, lower case, punctuation removed. */
function headingAnchor(heading: string): string {
  return heading
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** All anchors of a Markdown file; repeated headings get `-1`, `-2` as on GitHub. */
function anchorsOf(path: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  let fenced = false;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)?.[1];
    if (heading === undefined || heading === null) continue;
    const base = headingAnchor(heading);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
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

  it("links only to headings that exist", () => {
    let checked = 0;
    for (const file of DOCS) {
      for (const match of read(file).matchAll(/\]\(([^)\s]*)#([^)\s]+)\)/g)) {
        const [, target = "", anchor = ""] = match;
        if (/^[a-z]+:/.test(target)) continue;
        const path = target === "" ? join(ROOT, file) : resolve(ROOT, dirname(file), target);
        if (!path.endsWith(".md")) continue;
        checked += 1;
        expect(anchorsOf(path).has(anchor), `${file}: ${target}#${anchor}`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it("makes anchors the way GitHub does", () => {
    expect(headingAnchor("4. Module map")).toBe("4-module-map");
    expect(headingAnchor("Add a field to a wire format")).toBe("add-a-field-to-a-wire-format");
    expect(headingAnchor("`src/lib` (pure logic)")).toBe("srclib-pure-logic");
    expect(headingAnchor("Commits and pre-commit checks")).toBe("commits-and-pre-commit-checks");
  });
});
