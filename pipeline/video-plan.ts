/**
 * Pure planning of a video's encode: the output size, the frame rate, the ffmpeg arguments, where the
 * poster and the sprite frames are taken, and the identity that names the files (docs/video-plan.md,
 * "Encoding"). Nothing here runs a program or reads a file.
 */
import { createHash } from "node:crypto";
import { isHdrTransfer } from "./video-probe.ts";
import type { Rational, VideoProbe } from "./video-probe.ts";

/** Bump when the recipe changes in a way the constants below do not show: every video is encoded again. */
const RECIPE_VERSION = 1;
const VIDEO_PRESET = "slow";
const VIDEO_CRF = 23;
/** The frame rate cap, and the rate used when the source's is missing, nonsense or variable. */
const MAX_FPS = 30;
/** A source frame rate outside this range is metadata nonsense (a 90 000 time base, 0). */
const SANE_FPS: readonly [number, number] = [1, 240];

/** The longest edge of the rendition: 1920 by 1080, or 1080 by 1920 for a portrait source. */
const LONG_EDGE = 1920;
const SHORT_EDGE = 1080;

/**
 * Fits the displayed size inside 1920x1080 (landscape and square) or 1080x1920 (portrait), never
 * larger than the source, square pixels, both sides rounded down to an even number (at least 2).
 */
export function fitSize(width: number, height: number): { width: number; height: number } {
  const portrait = height > width;
  const boxWidth = portrait ? SHORT_EDGE : LONG_EDGE;
  const boxHeight = portrait ? LONG_EDGE : SHORT_EDGE;
  const scale = Math.min(1, boxWidth / width, boxHeight / height);
  const even = (value: number): number => Math.max(2, 2 * Math.floor(value / 2));
  return { width: even(width * scale), height: even(height * scale) };
}

const rateOf = (rate: Rational): number => rate.num / rate.den;

type FrameRate = {
  /** The `fps` filter's argument: a ratio like `24000/1001`, or `30`. */
  expression: string;
  value: number;
};

/**
 * The constant frame rate of the rendition: the source's own rate, at most 30; a variable-rate source
 * gets 30; a missing, zero or nonsense rate gets 30.
 */
export function chooseFrameRate(
  rFrameRate: Rational | null,
  variableFrameRate: boolean,
): FrameRate {
  const fallback: FrameRate = { expression: String(MAX_FPS), value: MAX_FPS };
  if (rFrameRate === null || variableFrameRate) return fallback;
  const value = rateOf(rFrameRate);
  if (!(value >= SANE_FPS[0] && value <= SANE_FPS[1])) return fallback;
  if (value > MAX_FPS + 1e-6) return fallback;
  const expression = rFrameRate.den === 1 ? String(rFrameRate.num) : `${rFrameRate.num}/${rFrameRate.den}`;
  return { expression, value };
}

/** Key frame interval in frames: two seconds. */
export function keyFrameInterval(fps: number): number {
  return Math.round(2 * fps);
}

function needsToneMapping(probe: Pick<VideoProbe, "colorTransfer">): boolean {
  return isHdrTransfer(probe.colorTransfer);
}

/** HDR to SDR in linear light, out in BT.709 (needs ffmpeg's zscale and tonemap filters). */
const HDR_CHAIN =
  "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv";

/** The `-vf` chain; `fps`, `width` and `height` are placeholders in the template the identity hashes. */
export function filterChain(options: {
  hdr: boolean;
  fps: string;
  width: number | string;
  height: number | string;
}): string {
  return [
    ...(options.hdr ? [HDR_CHAIN] : []),
    `fps=${options.fps}`,
    `scale=w=${options.width}:h=${options.height}:flags=lanczos:in_range=auto:out_range=tv`,
    "format=yuv420p",
    "setsar=1",
  ].join(",");
}

type EncodePlan = {
  width: number;
  height: number;
  fps: FrameRate;
  hdr: boolean;
  /** `0:a:<n>?`: the audio stream to keep; undefined: no audio. */
  audioIndex: number | undefined;
};

/** What the rendition will be like, from the probe. */
export function planEncode(probe: VideoProbe): EncodePlan {
  const size = fitSize(probe.width, probe.height);
  return {
    ...size,
    fps: chooseFrameRate(probe.rFrameRate, probe.variableFrameRate),
    hdr: needsToneMapping(probe),
    audioIndex: probe.audioIndex,
  };
}

/**
 * The ffmpeg arguments (an array: no shell, so `?` and `:` need no quoting). Metadata of every kind is
 * dropped (`-map_metadata -1`, no chapters, no data or subtitle streams, bit-exact muxing), the
 * rotation is baked into the pixels by ffmpeg's autorotate, `moov` goes first (`faststart`).
 */
export function buildEncodeArgs(input: string, output: string, plan: EncodePlan): string[] {
  const gop = keyFrameInterval(plan.fps.value);
  return [
    "-nostdin",
    "-hide_banner",
    "-loglevel", "error",
    "-nostats",
    "-progress", "pipe:1",
    "-y",
    "-i", input,
    "-map", "0:V:0",
    ...(plan.audioIndex === undefined ? ["-an"] : ["-map", `0:a:${plan.audioIndex}?`]),
    "-map_metadata", "-1",
    "-map_metadata:s", "-1",
    "-map_chapters", "-1",
    "-dn",
    "-sn",
    "-vf", filterChain({ hdr: plan.hdr, fps: plan.fps.expression, width: plan.width, height: plan.height }),
    "-c:v", "libx264",
    "-profile:v", "high",
    "-level:v", "4.1",
    "-preset", VIDEO_PRESET,
    "-crf", String(VIDEO_CRF),
    "-maxrate", "8M",
    "-bufsize", "16M",
    "-g", String(gop),
    "-color_primaries", "bt709",
    "-color_trc", "bt709",
    "-colorspace", "bt709",
    "-color_range", "tv",
    ...(plan.audioIndex === undefined
      ? []
      : ["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000"]),
    "-movflags", "+faststart",
    "-fflags", "+bitexact",
    "-f", "mp4",
    output,
  ];
}

/** One frame of the rendition as a PNG on stdout, at `seconds`; `scale` is `w:h` or undefined. */
export function buildFrameArgs(input: string, seconds: number, size?: { width: number; height: number }): string[] {
  return [
    "-nostdin",
    "-hide_banner",
    "-loglevel", "error",
    "-ss", seconds.toFixed(3),
    "-i", input,
    "-frames:v", "1",
    ...(size === undefined ? [] : ["-vf", `scale=w=${size.width}:h=${size.height}:flags=lanczos`]),
    "-f", "image2pipe",
    "-c:v", "png",
    "pipe:1",
  ];
}

/** The poster: the frame at 2 s, or the middle of a clip shorter than 4 s. */
export function posterTime(duration: number): number {
  return duration < 4 ? round3(duration / 2) : 2;
}

const SPRITE_FRAMES = 9;

/** The middle of each of nine equal bins of the timeline, in seconds (never past the end). */
export function spriteTimes(duration: number): number[] {
  return Array.from({ length: SPRITE_FRAMES }, (_, index) =>
    Math.min(duration, round3((duration * (index + 0.5)) / SPRITE_FRAMES)),
  );
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * Everything that changes the encoded bytes and is not the source: the recipe version, the preset, the
 * quality, the filter chain (with placeholders for the per-video numbers) and the ffmpeg version.
 * It is hashed into every file name of a video, so a new encoder, or a new recipe, renames them all.
 */
export function encodingIdentity(ffmpegVersion: string): string {
  return JSON.stringify({
    recipe: RECIPE_VERSION,
    preset: VIDEO_PRESET,
    crf: VIDEO_CRF,
    filter: filterChain({ hdr: false, fps: "<F>", width: "<W>", height: "<H>" }),
    hdr: HDR_CHAIN,
    ffmpeg: ffmpegVersion,
  });
}

export function encodingHash(identity: string): string {
  return createHash("sha256").update(identity).digest("hex");
}

/** First 8 hex digits of `sha256(source hash + encoding identity)`: in the name of every file of a video. */
export function videoHash8(sourceHash: string, identity: string): string {
  return createHash("sha256").update(sourceHash).update(identity).digest("hex").slice(0, 8);
}
