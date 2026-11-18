/**
 * The pictures of a video, taken from its finished rendition so that they match what plays: the poster
 * frame (a PNG that the photo path turns into variants, ThumbHash and colour) and the 3 by 3 sprite for
 * hover scrubbing (docs/video-plan.md, "Poster and sprite").
 */
import sharp from "sharp";
import { buildFrameArgs, spriteTimes } from "./video-plan.ts";
import { runFrame } from "./video-tools.ts";

/** A sprite above this many bytes is encoded again at a lower quality. */
export const SPRITE_MAX_BYTES = 120 * 1024;
/** Mozjpeg qualities tried in turn: the first that fits wins, the last one is kept regardless. */
const SPRITE_QUALITIES = [60, 50, 40] as const;
const COLUMNS = 3;
const ROWS = 3;

/**
 * One frame at `seconds` as PNG. A time that falls past the last frame (a very short clip, a duration
 * a little longer than the last packet) gives nothing, so the nearest decodable frame is used: just
 * before the end, then the first.
 */
export async function extractFrame(
  rendition: string,
  seconds: number,
  duration: number,
  size?: { width: number; height: number },
): Promise<Buffer> {
  for (const time of [seconds, Math.max(0, duration - 0.2), 0]) {
    const frame = await runFrame(buildFrameArgs(rendition, time, size));
    if (frame !== undefined) return frame;
  }
  throw new Error(`no frame could be read from the encoded video at ${seconds.toFixed(2)} s`);
}

/** Lays nine cells out row by row on one canvas and encodes it, stepping the quality down while it is large. */
export async function composeSprite(
  frames: readonly Buffer[],
  cell: { cellWidth: number; cellHeight: number },
  maxBytes: number = SPRITE_MAX_BYTES,
): Promise<{ data: Buffer; quality: number }> {
  if (frames.length !== COLUMNS * ROWS) throw new Error(`a sprite needs ${COLUMNS * ROWS} frames`);
  const canvas = await sharp({
    create: {
      width: cell.cellWidth * COLUMNS,
      height: cell.cellHeight * ROWS,
      channels: 3,
      background: { r: 0, g: 0, b: 0 },
    },
  })
    .composite(
      frames.map((input, index) => ({
        input,
        left: (index % COLUMNS) * cell.cellWidth,
        top: Math.floor(index / COLUMNS) * cell.cellHeight,
      })),
    )
    .raw()
    .toBuffer({ resolveWithObject: true });
  let last: { data: Buffer; quality: number } | undefined;
  for (const quality of SPRITE_QUALITIES) {
    const data = await sharp(canvas.data, { raw: canvas.info })
      .jpeg({ quality, mozjpeg: true, progressive: true })
      .toBuffer();
    last = { data, quality };
    if (data.length <= maxBytes) break;
  }
  if (!last) throw new Error("no sprite quality to try");
  return last;
}

/** Nine frames in the middle of nine equal bins of the rendition, as one JPEG, and the seconds they are at. */
export async function makeSprite(
  rendition: string,
  duration: number,
  cell: { cellWidth: number; cellHeight: number },
): Promise<{ data: Buffer; times: number[] }> {
  const times = spriteTimes(duration);
  const frames: Buffer[] = [];
  for (const time of times) {
    frames.push(
      await extractFrame(rendition, time, duration, { width: cell.cellWidth, height: cell.cellHeight }),
    );
  }
  const { data } = await composeSprite(frames, cell);
  return { data, times };
}
