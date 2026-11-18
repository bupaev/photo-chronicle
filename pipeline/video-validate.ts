/**
 * Checks a finished rendition before it is renamed into place (docs/video-plan.md, "Encoding"):
 * ffprobe says it is one H.264 stream (and at most one audio) of the planned size, as long as the
 * source and with no rotation left; ExifTool says it carries no personal metadata; and the file starts
 * with `moov` before `mdat`, so that it plays while it downloads. Pure parts are exported for tests.
 */
import { open } from "node:fs/promises";
import { ExifTool } from "exiftool-vendored";
import type { VideoProbe } from "./video-probe.ts";

/** How far the rendition's duration may be from the source's, in seconds. */
const DURATION_TOLERANCE = 0.5;

type Expected = { width: number; height: number; sourceDuration: number };

/** The problems of a re-encoded file's probe; an empty list means it is as planned. */
export function probeProblems(probe: VideoProbe, expected: Expected): string[] {
  const problems: string[] = [];
  if (probe.videoStreamCount !== 1) problems.push(`${probe.videoStreamCount} video streams, expected 1`);
  if (probe.streamCount - probe.videoStreamCount > 1 || (probe.streamCount - probe.videoStreamCount === 1 && !probe.hasAudio)) {
    problems.push("a stream other than one video and at most one audio");
  }
  if (probe.codec !== "h264") problems.push(`codec ${probe.codec}, expected h264`);
  if (probe.codedWidth !== expected.width || probe.codedHeight !== expected.height) {
    problems.push(`size ${probe.codedWidth}x${probe.codedHeight}, expected ${expected.width}x${expected.height}`);
  }
  if (probe.rotation !== 0) problems.push(`a rotation of ${probe.rotation} degrees is left in the file`);
  if (probe.duration === null) problems.push("no duration");
  else if (Math.abs(probe.duration - expected.sourceDuration) > DURATION_TOLERANCE) {
    problems.push(`duration ${probe.duration.toFixed(2)} s, the source has ${expected.sourceDuration.toFixed(2)} s`);
  }
  return problems;
}

/** Handler names that ffmpeg writes and that carry nothing about the owner. */
const GENERIC_HANDLERS = /^(?:Video|Sound)Handler$/;
/** Groups that exist only for personal or descriptive metadata, never in a clean rendition. */
const FORBIDDEN_GROUPS = /^(?:Keys|UserData|ItemList|XMP.*|IPTC|EXIF|GPS|MakerNotes|Photoshop|ICC_Profile)$/;
const GPS_TAG = /GPS|Location|Coordinates|xyz/i;
const PERSONAL_TAG = /^(?:Make|Model|Software|Artist|Title|Description|Comment|Author|Copyright)$/i;
const SYSTEM_GROUPS: ReadonlySet<string> = new Set(["System", "File", "ExifTool", "Composite"]);

/**
 * The problems in the tags of `exiftool -a -G1` (keys `Group:Tag`): GPS of any kind, a date that is
 * not a zero date, XMP, any `Keys`, `UserData` or `ItemList` item, personal tags, and handler names
 * other than the generic ones. Structural fields (brands, sizes, colour information) are allowed.
 */
export function metadataProblems(tags: Readonly<Record<string, unknown>>): string[] {
  const problems: string[] = [];
  for (const [key, value] of Object.entries(tags)) {
    const [group = "", tag = ""] = key.split(":");
    if (group === "System" || group === "ExifTool") continue;
    if (GPS_TAG.test(tag)) problems.push(`${key} (location)`);
    else if (FORBIDDEN_GROUPS.test(group)) problems.push(`${key} (${group} metadata)`);
    else if (PERSONAL_TAG.test(tag)) problems.push(`${key} (personal tag)`);
    else if (/Date$/.test(tag) && !SYSTEM_GROUPS.has(group)) {
      if (typeof value !== "string" || !/^0000:00:00 00:00:00/.test(value)) problems.push(`${key} (a date)`);
    } else if (tag === "HandlerDescription" && !(typeof value === "string" && GENERIC_HANDLERS.test(value))) {
      problems.push(`${key} (a handler name)`);
    }
  }
  return problems;
}

/** Types of the top-level boxes in the order they are in the file. */
type Atom = { type: string; size: number };

/** Walks the top-level boxes of an MP4 from `read(offset, length)` over a file of `fileSize` bytes. */
export async function topLevelAtoms(
  read: (offset: number, length: number) => Promise<Uint8Array>,
  fileSize: number,
): Promise<Atom[]> {
  const atoms: Atom[] = [];
  let offset = 0;
  while (offset + 8 <= fileSize) {
    const header = Buffer.from(await read(offset, 16));
    if (header.length < 8) break;
    let size = header.readUInt32BE(0);
    const type = header.toString("latin1", 4, 8);
    if (size === 1) {
      if (header.length < 16) break;
      size = Number(header.readBigUInt64BE(8));
    } else if (size === 0) {
      size = fileSize - offset;
    }
    if (size < 8) break;
    atoms.push({ type, size });
    offset += size;
  }
  return atoms;
}

/** `moov` must come before `mdat` (fast start), and the file must start with `ftyp`. */
export function atomProblems(atoms: readonly Atom[]): string[] {
  const types = atoms.map((atom) => atom.type);
  const problems: string[] = [];
  if (types[0] !== "ftyp") problems.push("the file does not start with ftyp");
  const moov = types.indexOf("moov");
  const mdat = types.indexOf("mdat");
  if (moov < 0 || mdat < 0) problems.push("moov or mdat is missing");
  else if (moov > mdat) problems.push("moov comes after mdat (no fast start)");
  return problems;
}

async function readAtoms(file: string): Promise<Atom[]> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    return await topLevelAtoms(async (offset, length) => {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      return buffer.subarray(0, bytesRead);
    }, size);
  } finally {
    await handle.close();
  }
}

/** Reads a file's tags the way the leak check does: every group, duplicates included. */
export type TagAuditor = {
  read: (file: string) => Promise<Record<string, unknown>>;
  close: () => Promise<void>;
};

export function createTagAuditor(): TagAuditor {
  const exiftool = new ExifTool({ taskTimeoutMillis: 60_000 });
  return {
    read: async (file) => ({ ...(await exiftool.readRaw(file, ["-a", "-G1"])) }),
    close: async () => {
      await exiftool.end();
    },
  };
}

/**
 * Throws, listing every problem, when `file` is not a clean rendition. `probe` is the ffprobe of the file.
 */
export async function validateRendition(
  auditor: TagAuditor,
  file: string,
  probe: VideoProbe,
  expected: Expected,
): Promise<void> {
  const problems = [
    ...probeProblems(probe, expected),
    ...metadataProblems(await auditor.read(file)),
    ...atomProblems(await readAtoms(file)),
  ];
  if (problems.length > 0) {
    throw new Error(`the encoded video failed its checks: ${problems.join("; ")}`);
  }
}
