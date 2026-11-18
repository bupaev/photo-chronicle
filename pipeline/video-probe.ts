/**
 * ffprobe, the facts about a source video the encoder needs: the displayed size (rotation and pixel
 * aspect applied), the frame rate and whether it varies, the duration, the audio track and the colour
 * transfer. `parseProbe` is pure (it reads ffprobe's JSON); `probeVideo` runs `ffprobe` with an
 * argument array, never through a shell.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";

const execFileAsync = promisify(execFile);

/** A frame rate as ffprobe prints it: `30000/1001`. */
export type Rational = { num: number; den: number };

export type VideoProbe = {
  /** Codec of the chosen video stream (`hevc`, `h264`, ...). */
  codec: string;
  /** Pixels as stored. */
  codedWidth: number;
  codedHeight: number;
  /** Pixels as shown: rotation and non-square pixels applied. */
  width: number;
  height: number;
  /** Degrees clockwise the player turns the picture (0, 90, 180 or 270), from the display matrix. */
  rotation: number;
  /** `r_frame_rate` and `avg_frame_rate`; null when absent or not a positive ratio. */
  rFrameRate: Rational | null;
  avgFrameRate: Rational | null;
  /** The two rates differ: the timestamps are not regular. */
  variableFrameRate: boolean;
  /** Seconds of the container (`format.duration`), else of the video stream. */
  duration: number | null;
  hasAudio: boolean;
  /** Index among the audio streams (`0:a:<n>`) of the default track, else of the first one. */
  audioIndex: number | undefined;
  /** `color_transfer` of the video stream, when it says. */
  colorTransfer: string | undefined;
  /** Number of streams of every kind (the first thing a re-encoded file is checked on). */
  streamCount: number;
  videoStreamCount: number;
};

/** Transfer functions of HDR video: PQ and HLG. */
const HDR_TRANSFERS: ReadonlySet<string> = new Set(["smpte2084", "arib-std-b67"]);

export function isHdrTransfer(transfer: string | undefined): boolean {
  return transfer !== undefined && HDR_TRANSFERS.has(transfer);
}

const streamSchema = z.looseObject({
  index: z.number().optional(),
  codec_type: z.string().optional(),
  codec_name: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  r_frame_rate: z.string().optional(),
  avg_frame_rate: z.string().optional(),
  sample_aspect_ratio: z.string().optional(),
  color_transfer: z.string().optional(),
  duration: z.union([z.string(), z.number()]).optional(),
  disposition: z.looseObject({ default: z.number().optional(), attached_pic: z.number().optional() }).optional(),
  tags: z.looseObject({ rotate: z.union([z.string(), z.number()]).optional() }).optional(),
  side_data_list: z
    .array(z.looseObject({ side_data_type: z.string().optional(), rotation: z.number().optional() }))
    .optional(),
});

const probeSchema = z.looseObject({
  streams: z.array(streamSchema).default([]),
  format: z.looseObject({ duration: z.union([z.string(), z.number()]).optional() }).default({}),
});

type Stream = z.infer<typeof streamSchema>;

export function parseRational(text: string | undefined): Rational | null {
  if (text === undefined) return null;
  const match = /^(\d+(?:\.\d+)?)(?:[/:](\d+(?:\.\d+)?))?$/.exec(text.trim());
  if (!match?.[1]) return null;
  const num = Number(match[1]);
  const den = match[2] === undefined ? 1 : Number(match[2]);
  return num > 0 && den > 0 && Number.isFinite(num / den) ? { num, den } : null;
}

const toNumber = (value: string | number | undefined): number | null => {
  if (value === undefined) return null;
  const number = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

/** Degrees clockwise (0, 90, 180, 270). ffprobe's display-matrix rotation is counter-clockwise. */
function rotationOf(stream: Stream): number {
  const matrix = stream.side_data_list?.find((side) => side.rotation !== undefined)?.rotation;
  const legacy = toNumber(stream.tags?.rotate) ?? undefined;
  const counterClockwise = matrix ?? legacy ?? 0;
  const clockwise = (((-Math.round(counterClockwise / 90) * 90) % 360) + 360) % 360;
  return clockwise;
}

function sampleAspect(text: string | undefined): number {
  const match = text === undefined ? null : /^(\d+):(\d+)$/.exec(text);
  if (!match?.[1] || !match[2]) return 1;
  const ratio = Number(match[1]) / Number(match[2]);
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

/** Whether two rates are the same rate (to 0.1 %, which a CFR file's two fields always are). */
function sameRate(a: Rational, b: Rational): boolean {
  const x = a.num / a.den;
  const y = b.num / b.den;
  return Math.abs(x - y) <= 0.001 * Math.max(x, y);
}

type ParsedProbe = { ok: true; probe: VideoProbe } | { ok: false; message: string };

/** Reads ffprobe's `-print_format json -show_format -show_streams` output. */
export function parseProbe(json: unknown): ParsedProbe {
  const parsed = probeSchema.safeParse(json);
  if (!parsed.success) return { ok: false, message: "ffprobe printed output that cannot be read" };
  const { streams, format } = parsed.data;
  // `V` in ffmpeg's selector: video streams that are not cover art.
  const videos = streams.filter(
    (stream) => stream.codec_type === "video" && stream.disposition?.attached_pic !== 1,
  );
  const video = videos[0];
  if (!video) return { ok: false, message: "no video stream (a file of another kind, or only cover art)" };
  const codedWidth = video.width ?? 0;
  const codedHeight = video.height ?? 0;
  if (codedWidth < 2 || codedHeight < 2) {
    return { ok: false, message: "the video stream has no usable size" };
  }
  const rotation = rotationOf(video);
  const sar = sampleAspect(video.sample_aspect_ratio);
  const shownWidth = Math.max(1, Math.round(codedWidth * sar));
  const turned = rotation === 90 || rotation === 270;
  const audio = streams.filter((stream) => stream.codec_type === "audio");
  const defaultAudio = audio.findIndex((stream) => stream.disposition?.default === 1);
  const rFrameRate = parseRational(video.r_frame_rate);
  const avgFrameRate = parseRational(video.avg_frame_rate);
  return {
    ok: true,
    probe: {
      codec: video.codec_name ?? "unknown",
      codedWidth,
      codedHeight,
      width: turned ? codedHeight : shownWidth,
      height: turned ? shownWidth : codedHeight,
      rotation,
      rFrameRate,
      avgFrameRate,
      variableFrameRate:
        rFrameRate !== null && avgFrameRate !== null && !sameRate(rFrameRate, avgFrameRate),
      duration: toNumber(format.duration) ?? toNumber(video.duration),
      hasAudio: audio.length > 0,
      audioIndex: audio.length === 0 ? undefined : Math.max(0, defaultAudio),
      colorTransfer: video.color_transfer,
      streamCount: streams.length,
      videoStreamCount: videos.length,
    },
  };
}

/** Runs ffprobe on a file. The error message says what is wrong with the file, not about ffprobe's paths. */
export async function probeVideo(file: string): Promise<VideoProbe> {
  let stdout: string;
  try {
    ({ stdout } = await execFileAsync(
      "ffprobe",
      ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-i", file],
      { maxBuffer: 16 * 1024 * 1024 },
    ));
  } catch (error) {
    const detail = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new Error(`ffprobe cannot read the file: ${detail}`);
  }
  const parsed = parseProbe(JSON.parse(stdout));
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.probe;
}
