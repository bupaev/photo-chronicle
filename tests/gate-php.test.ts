import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The PHP of the login gate (`gate/`) is tested with a tiny harness of its own
 * (`gate/tests/run.php`, no Composer): this runs it as part of `pnpm test`, and checks the rest
 * of what the host needs, which only a file scan can: the live host runs PHP 8.1, so nothing newer
 * may be used, and a missing `php` must fail loudly (never a silently skipped security test).
 */

const GATE = join(import.meta.dirname, "../gate");

function phpFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return phpFiles(path);
    return entry.name.endsWith(".php") ? [path] : [];
  });
}

/** Features after PHP 8.1: the host's version is the target (docs/publishing.md). */
const NEWER_THAN_8_1: [RegExp, string][] = [
  [/\breadonly\s+class\b/, "readonly classes (8.2)"],
  [/\bjson_validate\s*\(/, "json_validate (8.3)"],
  [
    /#\[\\?(?:SensitiveParameter|Override|Deprecated|AllowDynamicProperties)\]/,
    "attributes of 8.2 to 8.4",
  ],
  [
    /\bconst\s+(?:string|int|bool|array|float|mixed)\s+[A-Z_]+\s*=/,
    "typed constants (8.3)",
  ],
  [/\bRandom\\/, "the Random extension (8.2)"],
  [
    /\b(?:mb_str_pad|mb_trim|mb_ltrim|mb_rtrim|array_find|array_find_key|array_any|array_all|str_increment|str_decrement|ini_parse_quantity|curl_upkeep)\s*\(/,
    "functions of 8.3 to 8.5",
  ],
  [/\bpublic\s+(?:protected|private)\(set\)/, "asymmetric visibility (8.4)"],
  [/\|>/, "the pipe operator (8.5)"],
];

describe("the PHP of the gate", () => {
  it("has a php to run on", () => {
    const result = spawnSync("php", ["-r", "echo PHP_VERSION;"], { encoding: "utf8" });
    expect(
      result.status,
      "php must be installed to run the gate's tests (docs/development.md)",
    ).toBe(0);
    expect(result.stdout).toMatch(/^8\./);
  });

  it("passes its own test suite", () => {
    const result = spawnSync("php", [join(GATE, "tests/run.php")], { encoding: "utf8" });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toMatch(/\d+\/\d+ tests passed/);
  }, 120_000);

  it("has no syntax errors anywhere", () => {
    for (const file of phpFiles(GATE)) {
      expect(
        () => execFileSync("php", ["-l", file], { stdio: "pipe" }),
        file,
      ).not.toThrow();
    }
  });

  it("uses nothing newer than PHP 8.1", () => {
    const found: string[] = [];
    for (const file of phpFiles(GATE)) {
      const source = readFileSync(file, "utf8");
      for (const [pattern, what] of NEWER_THAN_8_1) {
        if (pattern.test(source)) found.push(`${file}: ${what}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("declares strict types in every file", () => {
    for (const file of phpFiles(GATE)) {
      expect(readFileSync(file, "utf8"), file).toMatch(
        /^<\?php\ndeclare\(strict_types=1\);/,
      );
    }
  });

  describe("the bootstrap (gate.php)", () => {
    /** The entry point as `pnpm gate:config` writes it, for a private folder with the given libraries. */
    function bootstrap(libs: Record<string, string>): string {
      const dir = mkdtempSync(join(tmpdir(), "chronicle-boot-"));
      mkdirSync(join(dir, "gate", "lib"), { recursive: true });
      for (const [name, code] of Object.entries(libs)) writeFileSync(join(dir, "gate", "lib", `${name}.php`), code);
      const template = readFileSync(join(GATE, "gate.php"), "utf8");
      const file = join(dir, "entry.php");
      writeFileSync(file, template.replace("'__PRIVATE_DIR__'", `'${dir}'`));
      return file;
    }
    /** Runs it with PHP asked to display errors, as a careless host might. */
    const run = (file: string) =>
      spawnSync("php", ["-d", "display_errors=1", "-d", "html_errors=0", file], { encoding: "utf8" });

    it("answers a plain Server error, and shows nothing of PHP's own message, when a library is missing", () => {
      const result = run(bootstrap({}));
      expect(result.stdout).toBe("Server error\n");
      expect(result.stdout).not.toMatch(/chronicle-boot|require|Warning|Fatal/);
    });

    it("answers the same for a syntax error in a library (a half-uploaded file)", () => {
      const result = run(bootstrap({ token: "<?php\nthis is not php {{{ SECRET_SOURCE_LINE\n" }));
      expect(result.stdout).toBe("Server error\n");
      expect(result.stdout).not.toContain("SECRET_SOURCE_LINE");
    });

    it("answers the same for a warning or an exception while loading", () => {
      expect(run(bootstrap({ token: '<?php echo $undefined_variable_here; throw new Exception("boom");' })).stdout).toBe("Server error\n");
      expect(run(bootstrap({ token: '<?php throw new RuntimeException("boom /secret/path");' })).stdout).toBe("Server error\n");
    });

    it("sets display_errors off and log_errors on before the first require", () => {
      const text = readFileSync(join(GATE, "gate.php"), "utf8");
      expect(text.indexOf("ini_set('display_errors', '0')")).toBeGreaterThan(-1);
      expect(text.indexOf("ini_set('log_errors', '1')")).toBeGreaterThan(-1);
      expect(text.indexOf("ini_set('display_errors', '0')")).toBeLessThan(text.indexOf("require "));
      expect(text.indexOf("set_error_handler")).toBeLessThan(text.indexOf("require "));
    });
  });
});
