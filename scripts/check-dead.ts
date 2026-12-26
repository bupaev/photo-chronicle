/**
 * Dead-code check (`pnpm check:dead`): lists exports that nothing imports, exports that are only
 * used inside their own file (a unit test importing a helper counts as a use), and dictionary keys (`src/i18n/en/`) that no
 * code references. Exit code 1 when anything is found.
 *
 * It reads the sources with the TypeScript parser (no type checker, so it takes about a second)
 * and `.astro` files by taking their frontmatter and `<script>` blocks. Blind spots go into
 * `scripts/check-dead.allowlist.json`, each with a reason: dynamic `import()` entry points, Astro
 * route exports, configuration files.
 *
 * Limits, so that a clean run is not read as more than it is: it is export-level, not
 * reachability (an export imported only by another unused export counts as used); tests count as
 * consumers (an export used only by its test passes); dictionary keys are matched by a regular
 * expression over `en.<path>` chains in the source, so a key reached through a variable or a
 * computed name is not seen (such uses need an allowlist entry) and a mention in a comment counts.
 * It is not extended on purpose.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_DIRS = ["src", "pipeline", "integrations", "e2e", "scripts", "tests"];
const EXTENSIONS = [".ts", ".astro", ".mjs"];
const SKIP_DIRS = new Set(["node_modules", "dist", ".astro", ".chronicle", "fixtures"]);
/** One file per section; `src/i18n/en.ts` gathers them. */
const DICTIONARY_DIR = "src/i18n/en";

type AllowedExport = { file: string; names: string[]; reason: string };
type AllowedKey = { key: string; reason: string };
type Allowlist = { exports: AllowedExport[]; dictionary: AllowedKey[] };

type ExportInfo = { name: string; internalUses: number };
type FileInfo = {
  path: string;
  exports: ExportInfo[];
  /** Resolved module path -> imported names (`*` for a namespace or a re-export of everything). */
  imports: Map<string, Set<string>>;
  source: string;
};

function isTest(path: string): boolean {
  return /\.(test|spec)\.ts$/.test(path) || path.startsWith("e2e/");
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path, out);
    } else if (EXTENSIONS.some((extension) => entry.name.endsWith(extension))) {
      out.push(path);
    }
  }
}

function listFiles(): string[] {
  const files: string[] = [];
  for (const dir of SOURCE_DIRS) if (existsSync(join(ROOT, dir))) walk(dir, files);
  for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
    if (entry.isFile() && EXTENSIONS.some((extension) => entry.name.endsWith(extension))) {
      files.push(entry.name);
    }
  }
  return files.sort();
}

/** The TypeScript of an `.astro` file: the frontmatter and the `<script>` blocks. */
function astroCode(text: string): string {
  const parts: string[] = [];
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (frontmatter?.[1] !== undefined) parts.push(frontmatter[1]);
  for (const match of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    if (match[1] !== undefined) parts.push(match[1]);
  }
  return parts.join("\n");
}

function resolveModule(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = `src/${specifier.slice(2)}`;
  else if (specifier.startsWith(".")) base = relative(ROOT, resolve(ROOT, dirname(from), specifier));
  else return null;
  const candidates = [
    base,
    ...EXTENSIONS.map((extension) => `${base}${extension}`),
    ...EXTENSIONS.map((extension) => `${base}/index${extension}`),
  ];
  return candidates.find((candidate) => existsSync(join(ROOT, candidate)) && /\.\w+$/.test(candidate) && candidate !== base) ??
    (existsSync(join(ROOT, base)) && /\.\w+$/.test(base) ? base : null);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node)
    ? (ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) ?? false)
    : false;
}

function parse(path: string): FileInfo {
  const text = readFileSync(join(ROOT, path), "utf8");
  const code = path.endsWith(".astro") ? astroCode(text) : text;
  const sourceFile = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const exportNames: string[] = [];
  const imports = new Map<string, Set<string>>();
  const identifierCounts = new Map<string, number>();

  const use = (specifier: string, name: string): void => {
    const module = resolveModule(path, specifier);
    if (module === null) return;
    const names = imports.get(module) ?? new Set<string>();
    names.add(name);
    imports.set(module, names);
  };

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const specifier = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (!clause) continue;
      if (clause.name) use(specifier, "default");
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) use(specifier, "*");
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          use(specifier, (element.propertyName ?? element.name).text);
        }
      }
    } else if (ts.isExportDeclaration(statement)) {
      const specifier = statement.moduleSpecifier;
      if (specifier && ts.isStringLiteral(specifier)) {
        const clause = statement.exportClause;
        if (!clause || ts.isNamespaceExport(clause)) use(specifier.text, "*");
        else for (const element of clause.elements) use(specifier.text, (element.propertyName ?? element.name).text);
        if (clause && ts.isNamedExports(clause)) {
          for (const element of clause.elements) exportNames.push(element.name.text);
        }
      } else if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) exportNames.push(element.name.text);
      }
    } else if (ts.isExportAssignment(statement)) {
      exportNames.push("default");
    } else if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name)) exportNames.push(declaration.name.text);
        }
      } else if (
        (ts.isFunctionDeclaration(statement) ||
          ts.isClassDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement) ||
          ts.isInterfaceDeclaration(statement) ||
          ts.isEnumDeclaration(statement)) &&
        statement.name
      ) {
        exportNames.push(
          hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ? "default" : statement.name.text,
        );
      }
    }
  }

  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      identifierCounts.set(node.text, (identifierCounts.get(node.text) ?? 0) + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  // A name is used inside its file when it appears more often than its declaration and export
  // specifiers account for.
  const declared = new Map<string, number>();
  for (const name of exportNames) declared.set(name, (declared.get(name) ?? 0) + 1);
  const exports = exportNames.map((name) => ({
    name,
    internalUses: (identifierCounts.get(name) ?? 0) - 1,
  }));
  return { path, exports, imports, source: code };
}

function globToRegExp(glob: string): RegExp {
  const pattern = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, ".*");
  return new RegExp(`^${pattern}$`);
}

function loadAllowlist(): Allowlist {
  const file = join(ROOT, "scripts/check-dead.allowlist.json");
  if (!existsSync(file)) return { exports: [], dictionary: [] };
  return JSON.parse(readFileSync(file, "utf8")) as Allowlist;
}

// --- exports -------------------------------------------------------------------------------

function checkExports(files: FileInfo[], allowlist: Allowlist): string[] {
  const importers = new Map<string, { production: Set<string>; test: Set<string> }>();
  const wholeModule = new Map<string, { production: boolean; test: boolean }>();
  for (const file of files) {
    for (const [module, names] of file.imports) {
      for (const name of names) {
        const key = `${module}\u0000${name}`;
        const entry = importers.get(key) ?? { production: new Set(), test: new Set() };
        entry[isTest(file.path) ? "test" : "production"].add(file.path);
        importers.set(key, entry);
      }
      if (names.has("*")) {
        const entry = wholeModule.get(module) ?? { production: false, test: false };
        entry[isTest(file.path) ? "test" : "production"] = true;
        wholeModule.set(module, entry);
      }
    }
  }
  const allowed = allowlist.exports.map((entry) => ({
    file: globToRegExp(entry.file),
    names: new Set(entry.names),
  }));
  const isAllowed = (path: string, name: string): boolean =>
    allowed.some((entry) => entry.file.test(path) && (entry.names.has("*") || entry.names.has(name)));

  const findings: string[] = [];
  for (const file of files) {
    for (const { name, internalUses } of file.exports) {
      if (isAllowed(file.path, name)) continue;
      const direct = importers.get(`${file.path}\u0000${name}`);
      const namespace = wholeModule.get(file.path);
      const production = (direct?.production.size ?? 0) > 0 || namespace?.production === true;
      const test = (direct?.test.size ?? 0) > 0 || namespace?.test === true;
      // Exported for a unit test is a legitimate reason: tests count as importers.
      if (production || test) continue;
      if (internalUses > 0) findings.push(`${file.path}: "${name}" is used only in its own file (drop the export)`);
      else findings.push(`${file.path}: "${name}" is never used`);
    }
  }
  return findings;
}

// --- dictionary ----------------------------------------------------------------------------

function dictionaryPaths(path: string): string[] {
  const text = readFileSync(join(ROOT, path), "utf8");
  const sourceFile = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const leaves: string[] = [];
  const walkObject = (node: ts.ObjectLiteralExpression, prefix: string): void => {
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)
        ? property.name.text
        : null;
      if (name === null) continue;
      const path = prefix === "" ? name : `${prefix}.${name}`;
      const value = ts.isAsExpression(property.initializer) ? property.initializer.expression : property.initializer;
      if (ts.isObjectLiteralExpression(value)) walkObject(value, path);
      else leaves.push(path);
    }
  };
  for (const statement of sourceFile.statements) {
    // An exported constant is a section, or a string of its own.
    if (!ts.isVariableStatement(statement) || !hasModifier(statement, ts.SyntaxKind.ExportKeyword)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name)) continue;
      const init = declaration.initializer;
      const value = init && ts.isAsExpression(init) ? init.expression : init;
      if (value && ts.isObjectLiteralExpression(value)) walkObject(value, declaration.name.text);
      else leaves.push(declaration.name.text);
    }
  }
  return leaves;
}

/** Property chains rooted at `en` in code: `en.nav.search` gives `nav.search`. */
function referencedChains(files: FileInfo[]): { chains: Set<string>; wholesale: Set<string> } {
  const chains = new Set<string>();
  // Prefixes whose children are reached some other way: `en.nav` assigned or indexed by a variable.
  const wholesale = new Set<string>();
  for (const file of files) {
    if (file.path.startsWith(DICTIONARY_DIR)) continue;
    const original = readFileSync(join(ROOT, file.path), "utf8");
    // Whole file text: it covers the markup of `.astro` files and the code of `.ts` files alike.
    for (const match of original.matchAll(/(?<![\w$.])en((?:\.[A-Za-z_$][\w$]*)+)(\[)?/g)) {
      const chain = (match[1] ?? "").slice(1);
      chains.add(chain);
      if (match[2] === "[") wholesale.add(chain);
    }
  }
  return { chains, wholesale };
}

function checkDictionary(files: FileInfo[], allowlist: Allowlist): string[] {
  const { chains, wholesale } = referencedChains(files);
  const allowed = new Set(allowlist.dictionary.map((entry) => entry.key));
  const findings: string[] = [];
  const sections = files.map((file) => file.path).filter((path) => path.startsWith(`${DICTIONARY_DIR}/`));
  const leaves = sections.flatMap((path) => dictionaryPaths(path).map((leaf) => ({ path, leaf })));
  if (leaves.length === 0) findings.push(`${DICTIONARY_DIR}: no strings found, the check reads nothing`);
  for (const { path, leaf } of leaves) {
    if (allowed.has(leaf)) continue;
    const used = [...chains].some((chain) => chain === leaf || leaf.startsWith(`${chain}.`));
    const viaIndex = [...wholesale].some((prefix) => leaf.startsWith(`${prefix}.`));
    if (!used && !viaIndex) findings.push(`${path}: "${leaf}" is never referenced`);
  }
  return findings;
}

const allowlist = loadAllowlist();
const files = listFiles().map(parse);
const findings = [...checkExports(files, allowlist), ...checkDictionary(files, allowlist)];

if (findings.length > 0) {
  console.error(findings.join("\n"));
  console.error(`\n${findings.length} finding(s). Remove the code or add a reason to scripts/check-dead.allowlist.json.`);
  process.exit(1);
}
console.log(`check:dead: ${files.length} files, no dead exports or dictionary keys.`);
