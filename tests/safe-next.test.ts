import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { safeNext } from "../src/lib/safe-next";

const table: unknown = JSON.parse(
  readFileSync(join(import.meta.dirname, "../gate/tests/next-cases.json"), "utf8"),
);

function cases(): [string, string][] {
  if (typeof table !== "object" || table === null || !("cases" in table))
    throw new Error("no cases");
  return table.cases as [string, string][];
}

describe("safeNext", () => {
  it("runs the table shared with the PHP gate", () => {
    expect(cases().length).toBeGreaterThan(40);
    for (const [input, expected] of cases()) {
      expect(safeNext(input), JSON.stringify(input)).toBe(expected);
    }
  });

  it("limits the length", () => {
    expect(safeNext(`/${"a".repeat(2000)}`)).toHaveLength(2001);
    expect(safeNext(`/${"a".repeat(2049)}`)).toBe("/");
  });

  it("treats a missing value as the home page", () => {
    expect(safeNext(null)).toBe("/");
    expect(safeNext(undefined)).toBe("/");
  });
});
