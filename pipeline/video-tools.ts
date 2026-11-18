/**
 * The system `ffmpeg` and `ffprobe`: the capability check at the start of a run with videos, and the
 * runs themselves (argument arrays, never a shell). Nothing here knows what a good encode is; the
 * recipe is `video-plan.ts`, the checks of the result are `video-validate.ts`.
 */
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const INSTALL_HINT = "install it with `brew install ffmpeg` (or your system's package manager)";

export type VideoTools = {
  /** `9.0.2` (the token after `ffmpeg version`); part of the encoding identity. */
  ffmpegVersion: string;
  /** `zscale` and `tonemap` are built in: HDR sources can be converted. */
  hdr: boolean;
};

async function output(program: string, args: string[]): Promise<string> {
  try {
    return (await execFileAsync(program, args, { maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    throw new Error(
      missing
        ? `${program} was not found, but the content root has videos: ${INSTALL_HINT}`
        : `${program} failed to run: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
    );
  }
}

/** The version token of `ffmpeg -version`'s first line, or the whole line when it has another shape. */
export function parseFfmpegVersion(text: string): string {
  const line = text.split("\n")[0] ?? "";
  return /^ff(?:mpeg|probe) version (\S+)/.exec(line)?.[1] ?? line.trim();
}

/** Names of the filters in `ffmpeg -filters` output (the third column of each row). */
function filterNames(text: string): Set<string> {
  return new Set(
    text.split("\n").flatMap((line) => {
      const name = /^\s[A-Z.]{3}\s+(\S+)\s/.exec(line)?.[1];
      return name === undefined ? [] : [name];
    }),
  );
}

/** Whether an encoder is listed in `ffmpeg -encoders` output (a row of six flag characters, then its name). */
function hasEncoder(text: string, name: string): boolean {
  return text.split("\n").some((line) => new RegExp(`^\\s[A-Z.]{6}\\s+${name}\\s`).test(line));
}

/**
 * Checks that the tools exist and can do the recipe: ffmpeg and ffprobe, `libx264` and `aac`. `zscale`
 * and `tonemap` are only reported (`hdr`): an HDR source fails on its own, with the way to fix it.
 */
export async function checkVideoTools(): Promise<VideoTools> {
  const version = await output("ffmpeg", ["-hide_banner", "-version"]);
  await output("ffprobe", ["-hide_banner", "-version"]);
  const encoders = await output("ffmpeg", ["-hide_banner", "-encoders"]);
  const missing = ["libx264", "aac"].filter((name) => !hasEncoder(encoders, name));
  if (missing.length > 0) {
    throw new Error(
      `this ffmpeg lacks the encoder ${missing.join(" and ")}: ${INSTALL_HINT}, a build with libx264`,
    );
  }
  const filters = filterNames(await output("ffmpeg", ["-hide_banner", "-filters"]));
  return {
    ffmpegVersion: parseFfmpegVersion(version),
    hdr: filters.has("zscale") && filters.has("tonemap"),
  };
}

/** Said when a source is HDR and the filters are missing. */
export const HDR_UNSUPPORTED_MESSAGE =
  "the video is HDR and this ffmpeg has no zscale and tonemap filters: install a full build (`brew install ffmpeg-full`), or export an SDR version from Lightroom";

/** `out_time_us=…` lines of `-progress pipe:1`, as a fraction of `duration` (0..1). */
export function progressFraction(line: string, duration: number): number | undefined {
  const match = /^out_time_(?:us|ms)=(\d+)$/.exec(line.trim());
  if (!match?.[1] || duration <= 0) return undefined;
  return Math.min(1, Number(match[1]) / 1e6 / duration);
}

/**
 * Runs ffmpeg for an encode. Reports progress as a fraction; a failure carries the last lines ffmpeg
 * printed (they name the file's problem, never a keyword or a name).
 */
export function runFfmpeg(
  args: readonly string[],
  duration: number,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    let errors = "";
    let pending = "";
    child.stderr.on("data", (chunk: Buffer) => {
      errors = (errors + chunk.toString()).slice(-4000);
    });
    child.stdout.on("data", (chunk: Buffer) => {
      const lines = (pending + chunk.toString()).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const fraction = progressFraction(line, duration);
        if (fraction !== undefined) onProgress(fraction);
      }
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg failed (exit ${code}): ${errors.trim().split("\n").slice(-3).join(" | ")}`));
    });
  });
}

/** One frame as PNG bytes; an empty result (a time past the last frame) is reported as `undefined`. */
export async function runFrame(args: readonly string[]): Promise<Buffer | undefined> {
  const { stdout } = await execFileAsync("ffmpeg", [...args], {
    encoding: "buffer",
    maxBuffer: 64 * 1024 * 1024,
  }).catch((error: unknown) => {
    throw new Error(`ffmpeg could not take a frame: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  });
  return stdout.length > 0 ? stdout : undefined;
}
