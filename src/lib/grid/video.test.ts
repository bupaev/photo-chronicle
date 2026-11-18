import { describe, expect, it } from "vitest";
import { renderStripItems } from "@/lib/photo/strip";
import type { GridItem } from "./item";
import { renderItem } from "./markup";
import {
  formatDuration,
  renderBadge,
  spriteBackgroundPosition,
  spriteCellAt,
  spriteProgress,
  videoName,
} from "./video";

const stillPhoto: GridItem = {
  id: "clip1",
  width: 1920,
  height: 1080,
  hash8: "3f9a1c72",
  color: "a1b2c3",
  takenAt: "2026-09-10T16:24",
  alt: "Waves",
};
const clip: GridItem = { ...stillPhoto, duration: 42 };

describe("formatDuration", () => {
  it("writes m:ss below an hour and h:mm:ss from it", () => {
    expect(formatDuration(1)).toBe("0:01");
    expect(formatDuration(42)).toBe("0:42");
    expect(formatDuration(60)).toBe("1:00");
    expect(formatDuration(605)).toBe("10:05");
    expect(formatDuration(3599)).toBe("59:59");
    expect(formatDuration(3600)).toBe("1:00:00");
    expect(formatDuration(3723)).toBe("1:02:03");
  });

  it("never shows 0:00", () => {
    expect(formatDuration(0)).toBe("0:01");
    expect(formatDuration(0.4)).toBe("0:01");
  });
});

describe("sprite cells", () => {
  it("maps the pointer's x to one of nine cells", () => {
    expect(spriteCellAt(0, 900)).toBe(0);
    expect(spriteCellAt(99, 900)).toBe(0);
    expect(spriteCellAt(100, 900)).toBe(1);
    expect(spriteCellAt(450, 900)).toBe(4);
    expect(spriteCellAt(899, 900)).toBe(8);
  });

  it("clamps outside the tile and ignores a tile without width", () => {
    expect(spriteCellAt(-20, 900)).toBe(0);
    expect(spriteCellAt(900, 900)).toBe(8);
    expect(spriteCellAt(5000, 900)).toBe(8);
    expect(spriteCellAt(10, 0)).toBe(0);
    expect(spriteCellAt(Number.NaN, 900)).toBe(0);
  });

  it("places a cell with percentages of a 300% sprite, row by row", () => {
    expect(spriteBackgroundPosition(0)).toBe("0% 0%");
    expect(spriteBackgroundPosition(1)).toBe("50% 0%");
    expect(spriteBackgroundPosition(2)).toBe("100% 0%");
    expect(spriteBackgroundPosition(3)).toBe("0% 50%");
    expect(spriteBackgroundPosition(4)).toBe("50% 50%");
    expect(spriteBackgroundPosition(8)).toBe("100% 100%");
    expect(spriteBackgroundPosition(99)).toBe("100% 100%");
    expect(spriteBackgroundPosition(-1)).toBe("0% 0%");
  });

  it("fills the progress line by ninths", () => {
    expect(spriteProgress(0)).toBeCloseTo(1 / 9);
    expect(spriteProgress(8)).toBe(1);
  });
});

describe("video tile markup", () => {
  it("adds the badge, the sprite and the name with 'video' to a video", () => {
    const html = renderItem(clip, { base: "/media" });
    expect(html).toContain('<span class="video-badge" aria-hidden="true">0:42</span>');
    expect(html).toContain('data-sprite="/media/2026/clip1.sprite.3f9a1c72.jpg"');
    expect(html).toContain('aria-label="Waves, video, 0:42"');
    expect(html).toContain('alt="Waves"');
  });

  it("leaves a photo as it was", () => {
    const html = renderItem(stillPhoto, { base: "/media" });
    expect(html).not.toContain("video-badge");
    expect(html).not.toContain("data-sprite");
    expect(html).not.toContain("aria-label");
  });

  it("uses the dictionary for the name and hides the badge from assistive technology", () => {
    expect(videoName("Waves", 3723)).toBe("Waves, video, 1:02:03");
    expect(renderBadge(5)).toContain('aria-hidden="true"');
  });
});

describe("video in the filmstrip", () => {
  it("shows the badge and names the link; a photo gets neither", () => {
    const html = renderStripItems(
      [
        { item: clip, current: false },
        { item: { ...stillPhoto, id: "photo1" }, current: false },
      ],
      "",
      "/media",
    );
    const [video = "", photo = ""] = html.split("</li>");
    expect(video).toContain('aria-label="Waves, video, 0:42"');
    expect(video).toContain("video-badge");
    expect(photo).not.toContain("video-badge");
    expect(photo).not.toContain("aria-label");
  });
});
