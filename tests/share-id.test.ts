import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHARE_ID_PATTERN } from "../src/lib/shares";

/** The share-id table the PHP gate runs too (gate/tests/shares_test.php): one canonical spelling, in both. */
const table: { valid: string[]; invalid: string[] } = JSON.parse(
  readFileSync(join(import.meta.dirname, "../gate/tests/share-id-cases.json"), "utf8"),
);

describe("share ids", () => {
  it("run the table shared with the PHP gate", () => {
    expect(table.valid.length).toBeGreaterThan(4);
    expect(table.invalid.length).toBeGreaterThan(12);
    for (const id of table.valid) expect(SHARE_ID_PATTERN.test(id), JSON.stringify(id)).toBe(true);
    for (const id of table.invalid) expect(SHARE_ID_PATTERN.test(id), JSON.stringify(id)).toBe(false);
  });
});
