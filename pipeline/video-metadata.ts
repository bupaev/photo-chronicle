/**
 * The descriptive metadata of a video. An exported video carries none of Lightroom's keywords, title or
 * caption (docs/video-plan.md, Phase 0), so they come from the Lightroom catalogue: the XMP stored there
 * goes through the same mapping as a photo's. The file gives the capture instant and the GPS fix. Privacy
 * is the union of both. A video the catalogue cannot vouch for is private with the reason `needs-review`.
 * Pure but for `readXmp`, which turns an XMP string into ExifTool's tags (see `exif-reader.ts`).
 */
import { createHash } from "node:crypto";
import type { PhotoMetadata } from "../src/lib/schema.ts";
import type { VideoLookupResult } from "./lightroom-catalog.ts";
import { METADATA_MAPPING_VERSION, extractFacts, firstString, mapMetadata, stripTags } from "./photo-metadata.ts";
import type { PhotoFacts, RawExif, RawValue } from "./photo-metadata.ts";
import { resolveVideoTakenAt } from "./video-taken-at.ts";
import type { TakenAtInput } from "./video-taken-at.ts";

/** Bump when this file's rules change: cached videos get their metadata mapped again (no re-encoding). */
const VIDEO_METADATA_VERSION = 1;

/** Where a video's descriptive metadata came from, kept in the cache. */
type MetadataSource = "catalogue" | "unmatched";

type VideoMetadata = {
  metadata: PhotoMetadata;
  facts: PhotoFacts;
  warnings: string[];
  source: MetadataSource;
  /** Changes when anything that feeds the metadata does (catalogue values, mapping, capture time). */
  metadataHash: string;
};

/** What the catalogue said, or that nobody asked. */
export type CatalogueAnswer = VideoLookupResult | { status: "unconfigured" };

/** The values of an earlier run, used when the catalogue cannot be read now. */
export type CachedVideoMetadata = {
  metadata: PhotoMetadata;
  facts: PhotoFacts;
  source: MetadataSource;
  metadataHash: string;
};

type Inputs = {
  fileName: string;
  /** What ExifTool reads from the video file itself. */
  fileRaw: RawExif;
  answer: CatalogueAnswer;
  /** `takenAt` and `utcOffset` of the folder's photos, for a capture offset. */
  neighbours: TakenAtInput["neighbours"];
  now: Date;
  cached?: CachedVideoMetadata | undefined;
  /** The catalogue's XMP packet as ExifTool's tags. */
  readXmp: (xmp: string) => Promise<RawExif>;
};

function list(value: RawValue): string[] {
  if (value === undefined) return [];
  return typeof value === "object" ? [...value] : [String(value)];
}

/** Both sets of facts: everyone named in either, every keyword, a private keyword in either, any doubt. */
export function unionFacts(a: PhotoFacts, b: PhotoFacts): PhotoFacts {
  const names = [...a.names];
  for (const name of b.names) {
    if (!names.some((known) => known.normalize("NFC").toLowerCase() === name.normalize("NFC").toLowerCase())) {
      names.push(name);
    }
  }
  const keywords = [...a.keywords];
  for (const keyword of b.keywords) {
    if (!keywords.some((known) => known.toLowerCase() === keyword.toLowerCase())) keywords.push(keyword);
  }
  return {
    names,
    faces: [...a.faces, ...b.faces],
    privateKeyword: a.privateKeyword || b.privateKeyword,
    keywords,
    regionsUnreadable: a.regionsUnreadable || b.regionsUnreadable,
    ...(a.needsReview === true || b.needsReview === true ? { needsReview: true } : {}),
  };
}

/** `2026-01-12T14:34:00` to ExifTool's `2026:01:12 14:34:00`. */
const toExifDate = (takenAt: string): string => takenAt.replace(/^(\d{4})-(\d{2})-(\d{2})T/, "$1:$2:$3 ");

/** What the file says about where it was taken: used when the XMP has no GPS (a Pixel's `UserData`). */
function fileFallbacks(file: RawExif, xmp: RawExif): RawExif {
  const xmpHasGps = xmp.gpsLatitude !== undefined && xmp.gpsLongitude !== undefined;
  return {
    make: xmp.make ?? file.make,
    model: xmp.model ?? file.model,
    ...(xmpHasGps
      ? {
          gpsLatitude: xmp.gpsLatitude,
          gpsLongitude: xmp.gpsLongitude,
          gpsLatitudeRef: xmp.gpsLatitudeRef,
          gpsLongitudeRef: xmp.gpsLongitudeRef,
        }
      : {
          gpsLatitude: file.gpsLatitude,
          gpsLongitude: file.gpsLongitude,
          gpsLatitudeRef: file.gpsLatitudeRef,
          gpsLongitudeRef: file.gpsLongitudeRef,
        }),
  };
}

const sha = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Decides what the catalogue's answer means for a video and maps it. */
export async function resolveVideoMetadata(inputs: Inputs): Promise<VideoMetadata> {
  const { fileName, fileRaw, answer, now } = inputs;
  const fileFacts = extractFacts(fileRaw);
  const warnings: string[] = [];

  if (
    (answer.status === "unavailable" || answer.status === "unconfigured") &&
    inputs.cached?.source === "catalogue"
  ) {
    // The cached facts and values stand; the folder's visibility and the people registry still apply on top.
    warnings.push(
      `${fileName}: ${
        answer.status === "unavailable"
          ? `Lightroom catalogue ${answer.catalogue} is unavailable (close Lightroom and run again)`
          : "CHRONICLE_LIGHTROOM_CATALOGS is not set"
      }, using the values of the last run`,
    );
    return { ...inputs.cached, facts: unionFacts(inputs.cached.facts, fileFacts), warnings };
  }

  let xmpRaw: RawExif = {};
  let facts: PhotoFacts;
  let source: MetadataSource;
  let lightroomWall: string | undefined;
  let hashed: unknown;
  if (answer.status === "found") {
    xmpRaw = await inputs.readXmp(answer.xmp);
    // The catalogue's own keyword tables count as well: a signal found in either place is a signal.
    const enriched: RawExif = {
      ...xmpRaw,
      xmpSubject: [...list(xmpRaw.xmpSubject), ...answer.keywords],
      hierarchicalSubject: [...list(xmpRaw.hierarchicalSubject), ...answer.hierarchical],
      xmpTitle: firstString(xmpRaw.xmpTitle, answer.title),
      xmpDescription: firstString(xmpRaw.xmpDescription, answer.caption),
    };
    xmpRaw = enriched;
    facts = unionFacts(extractFacts(enriched), fileFacts);
    source = "catalogue";
    lightroomWall = answer.captureTime;
    hashed = { status: "found", xmp: answer.xmp, keywords: answer.keywords, hierarchical: answer.hierarchical, caption: answer.caption, title: answer.title, captureTime: answer.captureTime };
  } else {
    facts = { ...fileFacts, needsReview: true };
    source = "unmatched";
    const why =
      answer.status === "not-found"
        ? "is not in any Lightroom catalogue"
        : answer.status === "ambiguous"
          ? `matches more than one Lightroom catalogue entry (${answer.where.join(", ")})`
          : answer.status === "unavailable"
            ? `could not be looked up: Lightroom catalogue ${answer.catalogue} is unavailable (close Lightroom and run again)`
            : "cannot be looked up: CHRONICLE_LIGHTROOM_CATALOGS is not set";
    warnings.push(`${fileName}: ${why}; held back as private (needs-review)`);
    hashed = { status: answer.status };
  }

  const takenAt = resolveVideoTakenAt({
    fileName,
    createDate: firstString(fileRaw.createDate),
    creationDate: firstString(fileRaw.creationDate),
    lightroomWall,
    neighbours: inputs.neighbours,
    now,
  });
  if (!takenAt) {
    throw new Error("no usable capture time in the video file or the catalogue, and no YYYYMMDD date prefix in the file name");
  }
  warnings.push(...takenAt.warnings);

  const merged: RawExif = {
    ...xmpRaw,
    ...fileFallbacks(fileRaw, xmpRaw),
    dateTimeOriginal: toExifDate(takenAt.takenAt),
    offsetTimeOriginal: takenAt.utcOffset ?? undefined,
    createDate: undefined,
    offsetTimeDigitized: undefined,
  };
  const mapped = mapMetadata(merged, fileName);
  if (!mapped) throw new Error("the capture time could not be mapped");
  const metadata: PhotoMetadata = {
    ...mapped.metadata,
    tags: stripTags(facts.keywords, facts.names),
  };
  return {
    metadata,
    facts,
    warnings,
    source,
    metadataHash: sha([VIDEO_METADATA_VERSION, METADATA_MAPPING_VERSION, hashed, takenAt.takenAt, takenAt.utcOffset, metadata.gps ?? null]),
  };
}
