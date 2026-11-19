import { describe, expect, it } from "vitest";
import type { Photo, VideoRecord } from "@/lib/schema";
import { cardImage } from "./cover";
import { photoAlt, photoToItem } from "./photo-item";

const photo: Photo = {
  kind: "photo",
  id: "p1",
  file: "x/P1.jpg",
  albumId: null,
  width: 4096,
  height: 2731,
  aspectRatio: 1.5,
  takenAt: "2026-09-10T16:24:10",
  utcOffset: null,
  tags: [],
  title: "Evening",
  people: [],
  visibility: "public",
  visibilityReasons: [],
  thumbhash: "YJqGPQw7sFlslqhFafSE+Q6oJ1h2iHB2Rw==",
  sourceHash: "a".repeat(64),
  download: { width: 4096, height: 2731, path: "2026/p1.full.3f9a1c72.jpg", bytes: 1 },
  variants: {
    avif: [{ width: 400, height: 267, path: "2026/p1.w400.3f9a1c72.avif", bytes: 1 }],
    jpeg: { width: 2048, height: 1365, path: "2026/p1.w2048.3f9a1c72.jpg", bytes: 1 },
  },
};

describe("photoToItem", () => {
  it("reduces a photo to what the grid renders", () => {
    expect(photoToItem(photo)).toEqual({
      id: "p1",
      width: 4096,
      height: 2731,
      hash8: "3f9a1c72",
      color: expect.stringMatching(/^[0-9a-f]{6}$/),
      takenAt: "2026-09-10T16:24",
      alt: "Evening",
    });
  });

  it("builds the item once per photo object", () => {
    expect(photoToItem(photo)).toBe(photoToItem(photo));
    // A reloaded index has new objects, so nothing stale is served.
    expect(photoToItem({ ...photo, title: "Morning" }).alt).toBe("Morning");
  });

  it("gives the alt text of a photo", () => {
    expect(photoAlt(photo)).toBe("Evening");
    expect(photoAlt({ ...photo, title: undefined })).toBe("Photo taken on 10 September 2026");
  });

  it("gives a photo no duration and a video its length rounded to the nearest second, at least 1", () => {
    expect(photoToItem(photo)).not.toHaveProperty("duration");
    const clip = (duration: number): VideoRecord => ({
      ...photo,
      kind: "video",
      video: {
        duration,
        sources: [
          { path: "2026/p1.video.3f9a1c72.mp4", type: "video/mp4", codec: "avc1", width: 1920, height: 1080, bytes: 1 },
        ],
        sprite: {
          path: "2026/p1.sprite.3f9a1c72.jpg",
          columns: 3,
          rows: 3,
          frames: 9,
          cellWidth: 480,
          cellHeight: 270,
          times: Array<number>(9).fill(0),
        },
        hasAudio: false,
      },
    });
    expect(photoToItem(clip(0.4)).duration).toBe(1);
    expect(photoToItem(clip(12)).duration).toBe(12);
    expect(photoToItem(clip(7.007)).duration).toBe(7);
    expect(photoToItem(clip(12.5)).duration).toBe(13);
    // A video is a cover through its poster: the card image comes from the poster variants (the grid fallback edge).
    expect(cardImage(clip(5), "/media").src).toBe("/media/2026/p1.w800.3f9a1c72.avif");
  });
});
