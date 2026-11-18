import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { SPRITE_MAX_BYTES, composeSprite } from "./video-frames.ts";

const cell = { cellWidth: 160, cellHeight: 90 };

async function frame(noise: boolean): Promise<Buffer> {
  const raw = noise
    ? randomBytes(cell.cellWidth * cell.cellHeight * 3)
    : Buffer.alloc(cell.cellWidth * cell.cellHeight * 3, 128);
  return sharp(raw, { raw: { width: cell.cellWidth, height: cell.cellHeight, channels: 3 } }).png().toBuffer();
}

describe("composeSprite", () => {
  it("lays nine cells out in a 3 by 3 JPEG and keeps q60 when it is small", async () => {
    const frames = await Promise.all(Array.from({ length: 9 }, () => frame(false)));
    const { data, quality } = await composeSprite(frames, cell);
    expect(quality).toBe(60);
    expect(data.length).toBeLessThanOrEqual(SPRITE_MAX_BYTES);
    const meta = await sharp(data).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 480, 270]);
  });

  it("steps the quality down to 50, then 40, while the sprite is above the limit", async () => {
    const frames = await Promise.all(Array.from({ length: 9 }, () => frame(true)));
    // Noise at this size is about 44 KB at q60, 37 KB at q50 and 30 KB at q40.
    const q60 = await composeSprite(frames, cell, 1e9);
    expect(q60.quality).toBe(60);
    expect((await composeSprite(frames, cell, 40_000)).quality).toBe(50);
    expect((await composeSprite(frames, cell, 33_000)).quality).toBe(40);
    // Even at q40 the last attempt is kept when it is still above the limit.
    const last = await composeSprite(frames, cell, 10);
    expect(last.quality).toBe(40);
    expect(last.data.length).toBeGreaterThan(10);
    expect(q60.data.length).toBeGreaterThan(last.data.length);
  });

  it("puts each frame in its own cell, row by row", async () => {
    const colours = [0, 30, 60, 90, 120, 150, 180, 210, 240];
    const frames = await Promise.all(
      colours.map((value) =>
        sharp({ create: { width: cell.cellWidth, height: cell.cellHeight, channels: 3, background: { r: value, g: value, b: value } } }).png().toBuffer(),
      ),
    );
    const { data } = await composeSprite(frames, cell);
    const raw = await sharp(data).raw().toBuffer({ resolveWithObject: true });
    const at = (column: number, row: number): number => {
      const x = column * cell.cellWidth + 10;
      const y = row * cell.cellHeight + 10;
      return raw.data[(y * raw.info.width + x) * raw.info.channels] ?? -1;
    };
    colours.forEach((value, index) => {
      expect(Math.abs(at(index % 3, Math.floor(index / 3)) - value)).toBeLessThan(6);
    });
  });

  it("refuses anything but nine frames", async () => {
    await expect(composeSprite([], cell)).rejects.toThrow("9 frames");
  });
});
