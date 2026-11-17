import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PHOTO_COUNT,
  TIMELINE_INITIAL,
  albums,
  clusterPhotos,
  folders,
  geoPhotos,
  photos,
  photosIn,
  stories,
  years,
} from "../e2e/fixtures/content";
import { albumId } from "../pipeline/ids";
import { parseFolderName } from "../pipeline/folder-name";

/**
 * The description of the synthetic end-to-end content must stay consistent with what it claims
 * (ids, collection ids as the pipeline derives them, the variety the specs rely on). No image is
 * generated here: this runs with the unit tests.
 */

const MARKDOWN = join(import.meta.dirname, "../e2e/fixtures/markdown");

describe("e2e fixture description", () => {
  it("has unique ids and the declared count", () => {
    expect(photos).toHaveLength(PHOTO_COUNT);
    expect(new Set(photos.map((photo) => photo.id)).size).toBe(PHOTO_COUNT);
    // Capture times are distinct except for the two photos that tie on purpose (ordering specs).
    expect(new Set(photos.map((photo) => photo.takenAt)).size).toBe(PHOTO_COUNT - 1);
  });

  it("names collections the way the pipeline does", () => {
    for (const { dirName, collection } of Object.values(folders)) {
      const parsed = parseFolderName(dirName);
      expect(parsed, dirName).not.toBeNull();
      if (!collection || !parsed) continue;
      const markdown = Object.values(folders).find((folder) => folder.dirName === dirName)?.markdown;
      const text = readFileSync(join(MARKDOWN, markdown ?? ""), "utf8");
      expect(text, dirName).toContain(`title: ${collection.title}`);
      expect(albumId(collection.title, parsed.date), dirName).toBe(collection.id);
    }
    expect(albums.length + stories.length).toBe(4);
  });

  it("has every markdown file", () => {
    for (const folder of Object.values(folders)) {
      if (folder.markdown) expect(existsSync(join(MARKDOWN, folder.markdown))).toBe(true);
    }
  });

  it("lets the story use every one of its photos", () => {
    const text = readFileSync(join(MARKDOWN, "lisbon-story.md"), "utf8");
    const used = new Set([...text.matchAll(/!\[\[(fx-\d+)\.jpg/g)].map((match) => match[1]));
    expect(used).toEqual(new Set(photosIn("lisbon").map((photo) => photo.id)));
  });

  it("has the variety the specs rely on", () => {
    const share = geoPhotos().length / PHOTO_COUNT;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
    expect(new Set(photos.flatMap((photo) => (photo.city ? [photo.city] : []))).size).toBe(2);
    const cluster = clusterPhotos();
    expect(cluster.length).toBeGreaterThan(2);
    expect(new Set(cluster.map((photo) => JSON.stringify(photo.gps))).size).toBe(1);
    expect(photos.filter((photo) => Math.max(photo.width, photo.height) === 4096).length).toBeGreaterThanOrEqual(3);
    expect(photos.filter((photo) => Math.max(photo.width, photo.height) < 400).length).toBeGreaterThanOrEqual(1);
    expect(photos.filter((photo) => photo.width / photo.height >= 3)).toHaveLength(1);
    expect(photos.some((photo) => photo.height > photo.width)).toBe(true);
    expect(years.length).toBeGreaterThanOrEqual(2);
    expect(new Set(photos.map((photo) => photo.takenAt.slice(0, 7))).size).toBeGreaterThanOrEqual(10);
    expect(photos.some((photo) => /[Ѐ-ӿ]/.test(photo.title ?? ""))).toBe(true);
    expect(photos.some((photo) => /[äöüÄÖÜ]/.test(photo.title ?? ""))).toBe(true);
    expect(new Set(photos.map((photo) => photo.camera.model)).size).toBe(2);
    expect(TIMELINE_INITIAL).toBeLessThan(PHOTO_COUNT);
  });
});
