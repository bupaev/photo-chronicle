import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrateLegacyState, previousManifest, publishPlaces, readPrivateRecord, recordManifest, targetSlug } from "./tree.ts";

let cwd = "";
beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "tree-test-"));
});
afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

const manifest = (name: string) => ({ version: 1 as const, recordedAt: "x", files: { [name]: "1" } });
const demo = { CHRONICLE_FTP_HOST: "203.0.113.7", CHRONICLE_FTP_DOCROOT: "domains/demo/public_html" };

describe("targets", () => {
  it("names a target by host and docroot, and falls back to local", () => {
    expect(targetSlug(demo)).toBe("203.0.113.7__domains-demo-public_html");
    expect(targetSlug({ CHRONICLE_FTP_HOST: "h" })).toBe("h__public_html");
    expect(targetSlug({})).toBe("local");
    expect(targetSlug(demo)).not.toBe(targetSlug({ ...demo, CHRONICLE_FTP_DOCROOT: "other" }));
  });

  it("keeps the state of two targets apart, outside .chronicle/", async () => {
    const one = publishPlaces(demo, cwd);
    const two = publishPlaces({ ...demo, CHRONICLE_FTP_HOST: "198.51.100.1" }, cwd);
    await recordManifest(one, manifest("a"));
    expect((await previousManifest(one)).recorded).toBe(true);
    expect((await previousManifest(two)).recorded).toBe(false);
    expect(one.stateDir.startsWith(join(cwd, ".chronicle-deploy"))).toBe(true);
  });
});

describe("previousManifest", () => {
  it("treats only a missing file as no manifest", async () => {
    const places = publishPlaces(demo, cwd);
    expect(await previousManifest(places)).toMatchObject({ recorded: false });
    await mkdir(places.stateDir, { recursive: true });
    await writeFile(places.manifestPath, "{not json");
    await expect(previousManifest(places)).rejects.toThrow();
    await rm(places.manifestPath);
    await mkdir(places.manifestPath); // a directory where the file should be: not ENOENT
    await expect(previousManifest(places)).rejects.toThrow();
  });

  it("aborts on an unreadable private record too", async () => {
    const places = publishPlaces(demo, cwd);
    expect(await readPrivateRecord(places)).toBeNull();
    await mkdir(places.stateDir, { recursive: true });
    await writeFile(join(places.stateDir, "published-private.json"), "[]");
    await expect(readPrivateRecord(places)).rejects.toThrow();
  });
});

describe("recordManifest", () => {
  it("keeps at most five backups, the newest", async () => {
    const places = publishPlaces(demo, cwd);
    for (let i = 0; i < 9; i += 1) {
      await recordManifest(places, manifest(`f${i}`));
      await new Promise((done) => setTimeout(done, 3));
    }
    const names = await readdir(places.stateDir);
    expect(names.filter((name) => /^published-manifest\.\d+\.json$/.test(name))).toHaveLength(5);
    expect(JSON.parse(await readFile(places.manifestPath, "utf8")).files).toEqual({ f8: "1" });
  });
});

describe("migrateLegacyState", () => {
  it("moves the old single files to the target once", async () => {
    const places = publishPlaces(demo, cwd);
    await mkdir(places.legacyDir, { recursive: true });
    await writeFile(join(places.legacyDir, "published-manifest.json"), JSON.stringify(manifest("old")));
    await writeFile(join(places.legacyDir, "published-manifest.123.json"), JSON.stringify(manifest("older")));
    await writeFile(join(places.legacyDir, "deploy-later.json"), "{}");
    await writeFile(join(places.legacyDir, "index.json"), "{}");
    expect(await migrateLegacyState(places)).toBe(true);
    expect((await previousManifest(places)).manifest.files).toEqual({ old: "1" });
    expect(await readdir(places.legacyDir)).toEqual(["index.json"]);
    expect(await migrateLegacyState(places)).toBe(false);
  });

  it("does not move it onto a second target, nor when there is no target", async () => {
    const one = publishPlaces(demo, cwd);
    await mkdir(one.legacyDir, { recursive: true });
    await writeFile(join(one.legacyDir, "published-manifest.json"), JSON.stringify(manifest("old")));
    expect(await migrateLegacyState(publishPlaces({}, cwd))).toBe(false);
    expect(await migrateLegacyState(one)).toBe(true);
    expect(await migrateLegacyState(publishPlaces({ ...demo, CHRONICLE_FTP_HOST: "198.51.100.1" }, cwd))).toBe(false);
  });
});
