import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createZipWriter } from "../src/lib/download/zip";

/**
 * The ZIP writer's output must open in a real unzip, not only in our own reader (`src/lib/download/zip.test.ts`):
 * the classic layout and every ZIP64 record forced with a low threshold. Skipped where `unzip` is not installed.
 */

const unzip = spawnSync("unzip", ["-v"]).status === 0;

function pattern(length: number, seed: number): Uint8Array {
  const data = new Uint8Array(length);
  let state = seed;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[i] = state >>> 24;
  }
  return data;
}

const files = [
  { name: "album/01-fx-001.jpg", data: pattern(5000, 1) },
  { name: "album/02-fx-002.mp4", data: pattern(70_001, 2) },
  { name: "album/03-пустой.jpg", data: new Uint8Array(0) },
  { name: "album/04-fx-004.jpg", data: pattern(1, 4) },
];

async function archive(options: { threshold?: number; maxEntries?: number } = {}): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const writer = createZipWriter({ sink: (part) => void parts.push(part), ...options });
  for (const file of files) await writer.addFile(file.name, file.data.length, [file.data.subarray(0, 700), file.data.subarray(700)]);
  await writer.finish();
  return Buffer.concat(parts);
}

function inTempDir<T>(zip: Uint8Array, work: (path: string, dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "chronicle-zip-"));
  try {
    const path = join(dir, "archive.zip");
    writeFileSync(path, zip);
    return work(path, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!unzip)("the ZIP writer against unzip", () => {
  it.each([
    ["classic", {}],
    ["every entry and the end in ZIP64", { threshold: 1 }],
    ["ZIP64 from the second entry's offset", { threshold: 5000 }],
    ["ZIP64 end record by entry count", { maxEntries: 3 }],
  ])("passes `unzip -t` and extracts the same bytes: %s", async (_label, options) => {
    const zip = await archive(options);
    inTempDir(zip, (path, dir) => {
      const test = spawnSync("unzip", ["-t", path], { encoding: "utf8" });
      expect(test.status, test.stdout + test.stderr).toBe(0);
      expect(test.stdout).toContain("No errors detected");
      const list = spawnSync("unzip", ["-Z1", path], { encoding: "utf8" });
      const names = list.stdout.trim().split("\n");
      expect(names).toHaveLength(files.length);
      expect([names[0], names[1], names[3]]).toEqual([files[0]?.name, files[1]?.name, files[3]?.name]);
      const extract = spawnSync("unzip", ["-o", "-q", path, "-d", join(dir, "out")], { encoding: "utf8" });
      expect(extract.status, extract.stderr).toBe(0);
      expect(readFileSync(join(dir, "out", "album", "02-fx-002.mp4")).equals(Buffer.from(files[1]?.data ?? []))).toBe(true);
      expect(readFileSync(join(dir, "out", "album", "01-fx-001.jpg")).equals(Buffer.from(files[0]?.data ?? []))).toBe(true);
    });
  });
});
