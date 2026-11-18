/**
 * The per-video step of the pipeline, the video's counterpart of `photo-step.ts`: given a source file
 * and the cache, decide whether to reuse, refresh the metadata of, repair or encode the video, and produce
 * its record (`kind: "video"`) and cache entry. The poster frame is taken from the finished rendition and
 * goes through the photo path's sharp functions, so it has variants, a ThumbHash and a colour like a
 * photo (docs/video-plan.md).
 */
import { mkdir, mkdtemp, rename, rm, stat, chmod, open, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { mediaDiskPath, pathPrefix, pathWithoutPrefix, spriteGeometry, spritePath, variantPath, videoRenditionPath } from "../src/lib/media-spec.ts";
import { photoMetadataSchema } from "../src/lib/schema.ts";
import type { Photo, VideoAttachment, VideoRecord, Variant } from "../src/lib/schema.ts";
import { decideVideoCache, trustedSourceHash } from "./cache.ts";
import type { Cache, CacheEntry, SourceFingerprint } from "./cache.ts";
import type { ExifReader } from "./exif-reader.ts";
import { writeFileAtomic } from "./fs-utils.ts";
import type { PeopleRegistry } from "./people.ts";
import { METADATA_MAPPING_VERSION, NO_FACTS } from "./photo-metadata.ts";
import type { RawExif } from "./photo-metadata.ts";
import { assembleBase, relocateVariants, relocatedPath, targetOf } from "./photo-step.ts";
import type { MediaMove, PhotoDeps, PhotoOutcome, PhotoParts, Placement, Target } from "./photo-step.ts";
import { planVariants, variantExtension } from "./photo-variants.ts";
import type { EncodingSettings, VariantPlan } from "./photo-variants.ts";
import type { SourcePhoto } from "./scan.ts";
import { resolveVisibility } from "./visibility.ts";
import { extractFrame, makeSprite } from "./video-frames.ts";
import { resolveVideoMetadata } from "./video-metadata.ts";
import type { CachedVideoMetadata, CatalogueAnswer } from "./video-metadata.ts";
import { buildEncodeArgs, encodingHash, planEncode, posterTime, videoHash8 } from "./video-plan.ts";
import { probeVideo } from "./video-probe.ts";
import { HDR_UNSUPPORTED_MESSAGE, runFfmpeg } from "./video-tools.ts";
import type { VideoTools } from "./video-tools.ts";
import type { LightroomCatalogs } from "./lightroom-catalog.ts";
import { validateRendition } from "./video-validate.ts";
import type { TagAuditor } from "./video-validate.ts";
import { parseFileNameDate } from "./folder-name.ts";
import type { TakenAtInput } from "./video-taken-at.ts";

/** Everything that is the same for every video of a run. */
export type VideoRuntime = {
  tools: VideoTools;
  /** The encoding identity (`video-plan.ts`) and its hash. */
  identity: string;
  auditor: TagAuditor;
  /** The Lightroom catalogues; absent when `CHRONICLE_LIGHTROOM_CATALOGS` is not set. */
  catalogues: LightroomCatalogs | undefined;
  /** The photos of a folder, for a capture offset. */
  neighbours: (dirName: string | null) => TakenAtInput["neighbours"];
  now: Date;
  /** Scratch folder (inside the pipeline output, outside both media roots). */
  tempDir: string;
  info: (message: string) => void;
};

export type VideoContext = {
  outDir: string;
  people: PeopleRegistry;
  settings: EncodingSettings;
  force: boolean;
  cache: Cache;
  exif: ExifReader;
  deps: PhotoDeps;
  runtime: VideoRuntime;
};

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

async function sizeOf(path: string): Promise<number | undefined> {
  return stat(path).then((info) => (info.isFile() ? info.size : undefined), () => undefined);
}

/** A JPEG that starts with SOI and ends with EOI: a sprite cut short fails this. */
async function isCompleteJpeg(path: string): Promise<boolean> {
  const size = await sizeOf(path);
  if (size === undefined || size < 4) return false;
  const handle = await open(path, "r");
  try {
    const head = Buffer.alloc(2);
    const tail = Buffer.alloc(2);
    await handle.read(head, 0, 2, 0);
    await handle.read(tail, 0, 2, size - 2);
    return head.equals(Buffer.from([0xff, 0xd8])) && tail.equals(Buffer.from([0xff, 0xd9]));
  } finally {
    await handle.close();
  }
}

const diskOf = (outDir: string, path: string): string => join(outDir, mediaDiskPath(path));

/** The rendition files exist with the sizes the record says. */
async function renditionIntact(outDir: string, video: VideoRecord): Promise<boolean> {
  const checks = await Promise.all(
    video.video.sources.map(async (source) => (await sizeOf(diskOf(outDir, source.path))) === source.bytes),
  );
  return checks.every(Boolean);
}

/** The poster variants (by their recorded size) and the sprite (a complete JPEG) are on disk. */
async function extrasIntact(outDir: string, video: VideoRecord): Promise<boolean> {
  const variants = [...video.variants.avif, video.variants.jpeg];
  const checks = await Promise.all([
    ...variants.map(async (variant) => (await sizeOf(diskOf(outDir, variant.path))) === variant.bytes),
    isCompleteJpeg(diskOf(outDir, video.video.sprite.path)),
  ]);
  return checks.every(Boolean);
}

const privateWrite = (path: string) =>
  path.startsWith("private/") ? { mode: 0o600, dirMode: 0o700 } : {};

type Poster = { size: { width: number; height: number }; thumbhash: string; variants: Photo["variants"] };

/** The poster frame through the photo path's sharp functions: variants, ThumbHash and size. */
async function makePoster(
  rendition: string,
  duration: number,
  workDir: string,
  target: Target,
  id: string,
  hash8: string,
  context: VideoContext,
): Promise<Poster> {
  const frame = join(workDir, "poster.png");
  await writeFile(frame, await extractFrame(rendition, posterTime(duration), duration));
  const { deps, settings, outDir } = context;
  const size = await deps.readSourceInfo(frame);
  const plans = planVariants(size.width, size.height, settings);
  const encode = async (plan: VariantPlan): Promise<Variant> => {
    const data = await deps.encodeVariant(frame, plan, settings);
    const path = `${target.prefix}${variantPath(target.year, id, plan.longEdge, hash8, variantExtension(plan.format))}`;
    await writeFileAtomic(diskOf(outDir, path), data, privateWrite(path));
    return { width: plan.width, height: plan.height, path, bytes: data.length };
  };
  const [thumbhash, avif, jpeg] = await Promise.all([
    deps.createThumbHash(frame),
    Promise.all(plans.avif.map(encode)),
    encode(plans.jpeg),
  ]);
  return { size, thumbhash, variants: { avif, jpeg } };
}

type VideoParts = PhotoParts & { video: VideoAttachment };

function assembleVideo(parts: VideoParts): VideoRecord {
  const { video, ...rest } = parts;
  return { kind: "video", ...assembleBase(rest), video };
}

/** A year for the catalogue lookup order, and the file's UTC instant if it has a sensible one. */
function lookupHints(raw: RawExif, fileName: string, now: Date): { year: number; utc: Date | undefined } {
  const text = typeof raw.createDate === "string" ? raw.createDate : undefined;
  const match = text === undefined ? null : /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (match) {
    const [, y, mo, d, h, mi, s] = match.map(Number);
    const utc = new Date(Date.UTC(y ?? 0, (mo ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0, s ?? 0));
    if (y !== undefined && y >= 1990 && utc.getTime() <= now.getTime() + 86_400_000) return { year: y, utc };
  }
  const prefix = parseFileNameDate(fileName);
  return { year: prefix === null ? now.getUTCFullYear() : Number(prefix.slice(0, 4)), utc: undefined };
}

/** Relocates every file of a video to the audience and year it now belongs to, returning the renames. */
function relocateVideo(
  record: VideoRecord,
  target: Target,
): { variants: Photo["variants"]; video: VideoAttachment; moves: MediaMove[] } {
  const { variants, moves } = relocateVariants(record.variants, target);
  const move = <T extends { path: string }>(item: T): T => {
    const path = relocatedPath(item.path, target);
    if (path === item.path) return item;
    moves.push({ from: mediaDiskPath(item.path), to: mediaDiskPath(path) });
    return { ...item, path };
  };
  const video: VideoAttachment = {
    ...record.video,
    sources: record.video.sources.map(move),
    sprite: move(record.video.sprite),
  };
  return { variants, video, moves };
}

/** Writes the rendition to its place: a rename within the output folder, owner-only in the private root. */
async function placeRendition(outDir: string, from: string, path: string): Promise<void> {
  const to = diskOf(outDir, path);
  const isPrivate = path.startsWith("private/");
  await mkdir(join(to, ".."), { recursive: true, ...(isPrivate ? { mode: 0o700 } : {}) });
  await rename(from, to);
  if (isPrivate) await chmod(to, 0o600);
}

type Encoded = { video: VideoAttachment; poster: Poster; encodeMs: number };

/** Probe, encode, validate, poster and sprite; everything lands under `target` only when all of it worked. */
async function encodeVideo(
  source: SourcePhoto,
  sourceHash: string,
  hash8: string,
  target: Target,
  context: VideoContext,
  fingerprint: SourceFingerprint,
): Promise<Encoded> {
  const { runtime, outDir } = context;
  const started = Date.now();
  const probe = await probeVideo(source.absolutePath);
  if (probe.duration === null || probe.duration < 0.1) {
    throw new Error("the video has no duration of at least 0.1 s");
  }
  const plan = planEncode(probe);
  if (plan.hdr && !runtime.tools.hdr) throw new Error(HDR_UNSUPPORTED_MESSAGE);

  await mkdir(runtime.tempDir, { recursive: true });
  const work = await mkdtemp(join(runtime.tempDir, "encode-"));
  try {
    const rendition = join(work, "rendition.mp4");
    runtime.info(
      `  encoding ${source.file} (${probe.width}x${probe.height}, ${probe.duration.toFixed(1)} s) to ${plan.width}x${plan.height} at ${plan.fps.expression} fps${plan.hdr ? ", tone mapped from HDR" : ""}`,
    );
    let reported = 0;
    await runFfmpeg(buildEncodeArgs(source.absolutePath, rendition, plan), probe.duration, (fraction) => {
      const step = Math.floor(fraction * 4) * 25;
      if (step > reported && step < 100) {
        reported = step;
        runtime.info(`    ${step}%`);
      }
    });

    const encodedProbe = await probeVideo(rendition);
    await validateRendition(runtime.auditor, rendition, encodedProbe, {
      width: plan.width,
      height: plan.height,
      sourceDuration: probe.duration,
    });
    const duration = round3(encodedProbe.duration ?? probe.duration);
    const cell = spriteGeometry(plan.width, plan.height);
    const poster = await makePoster(rendition, duration, work, target, source.id, hash8, context);
    const sprite = await makeSprite(rendition, duration, cell);

    // The source must be the file that was hashed: if it changed during the encode, nothing is kept.
    const info = await stat(source.absolutePath);
    const again = await context.deps.hashSource(source.absolutePath, "");
    if (info.size !== fingerprint.sourceSize || again.sourceHash !== sourceHash) {
      throw new Error("the source file changed while it was being encoded; run the pipeline again");
    }

    const renditionPath = `${target.prefix}${videoRenditionPath(target.year, source.id, hash8)}`;
    const sprite_path = `${target.prefix}${spritePath(target.year, source.id, hash8)}`;
    await writeFileAtomic(diskOf(outDir, sprite_path), sprite.data, privateWrite(sprite_path));
    const bytes = (await stat(rendition)).size;
    await placeRendition(outDir, rendition, renditionPath);
    return {
      poster,
      encodeMs: Date.now() - started,
      video: {
        duration,
        sources: [
          {
            path: renditionPath,
            type: "video/mp4",
            codec: "avc1",
            width: plan.width,
            height: plan.height,
            bytes,
          },
        ],
        sprite: {
          path: sprite_path,
          columns: 3,
          rows: 3,
          frames: 9,
          cellWidth: cell.cellWidth,
          cellHeight: cell.cellHeight,
          times: sprite.times,
        },
        hasAudio: probe.hasAudio,
      },
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Makes the poster variants and the sprite again from a rendition that is already in place. */
async function repairExtras(
  record: VideoRecord,
  hash8: string,
  context: VideoContext,
): Promise<{ poster: Poster; video: VideoAttachment }> {
  const { runtime, outDir } = context;
  await mkdir(runtime.tempDir, { recursive: true });
  const work = await mkdtemp(join(runtime.tempDir, "repair-"));
  try {
    const rendition = diskOf(outDir, record.video.sources[0]?.path ?? "");
    // The files are repaired where the record says they are; any move to another year or audience follows.
    const spriteFile = record.video.sprite.path;
    const target: Target = { prefix: pathPrefix(spriteFile), year: pathWithoutPrefix(spriteFile).slice(0, 4) };
    const poster = await makePoster(rendition, record.video.duration, work, target, record.id, hash8, context);
    const sprite = await makeSprite(rendition, record.video.duration, {
      cellWidth: record.video.sprite.cellWidth,
      cellHeight: record.video.sprite.cellHeight,
    });
    await writeFileAtomic(diskOf(outDir, record.video.sprite.path), sprite.data, privateWrite(record.video.sprite.path));
    return { poster, video: { ...record.video, sprite: { ...record.video.sprite, times: sprite.times } } };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function readXmp(xmp: string, context: VideoContext): Promise<RawExif> {
  const { runtime } = context;
  await mkdir(runtime.tempDir, { recursive: true });
  const work = await mkdtemp(join(runtime.tempDir, "xmp-"));
  try {
    const file = join(work, "catalogue.xmp");
    await writeFile(file, xmp, { mode: 0o600 });
    return await context.exif.read(file);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

function cachedMetadata(entry: CacheEntry | undefined): CachedVideoMetadata | undefined {
  if (!entry?.video || entry.photo.kind !== "video") return undefined;
  return {
    metadata: photoMetadataSchema.parse(entry.photo),
    facts: entry.facts ?? NO_FACTS,
    source: entry.video.source,
    metadataHash: entry.video.metadataHash,
  };
}

function catalogueAnswer(
  source: SourcePhoto,
  raw: RawExif,
  context: VideoContext,
): CatalogueAnswer {
  const { catalogues, now } = context.runtime;
  if (!catalogues) return { status: "unconfigured" };
  const { year, utc } = lookupHints(raw, source.fileName, now);
  return catalogues.lookupVideo({
    fileName: source.fileName,
    year,
    ...(utc ? { captureTimeUtc: utc } : {}),
  });
}

/**
 * Decides what a video needs and does it. The catalogue is asked on every run (a keyword typed in
 * Lightroom must be seen); the file is encoded only when its bytes or the encoding changed. A failure is
 * returned, not thrown, so one bad video does not stop the others.
 */
export async function processVideo(
  source: SourcePhoto,
  placement: Placement,
  context: VideoContext,
): Promise<PhotoOutcome> {
  try {
    const { runtime, cache, outDir } = context;
    const info = await stat(source.absolutePath);
    const fingerprint: SourceFingerprint = { sourceSize: info.size, sourceMtimeMs: info.mtimeMs };
    const entry = cache.entries[source.id];
    const sourceHash =
      trustedSourceHash(entry, fingerprint, context.force) ??
      (await context.deps.hashSource(source.absolutePath, "")).sourceHash;
    const hash8 = videoHash8(sourceHash, runtime.identity);
    const encoding = encodingHash(runtime.identity);

    const raw = await context.exif.read(source.absolutePath);
    const answer = catalogueAnswer(source, raw, context);
    const resolvedMeta = await resolveVideoMetadata({
      fileName: source.fileName,
      fileRaw: raw,
      answer,
      neighbours: runtime.neighbours(source.dirName),
      now: runtime.now,
      cached: cachedMetadata(entry),
      readXmp: (xmp) => readXmp(xmp, context),
    });
    const resolved = resolveVisibility(resolvedMeta.facts, context.people, placement.container);
    const target = targetOf(resolved, resolvedMeta.metadata.takenAt);

    const cached = entry?.photo.kind === "video" ? entry.photo : undefined;
    const decision = decideVideoCache({
      entry: cached === undefined ? undefined : entry,
      sourceHash,
      encodingHash: encoding,
      metadataHash: resolvedMeta.metadataHash,
      force: context.force,
      renditionPresent: cached !== undefined && (await renditionIntact(outDir, cached)),
      extrasPresent: cached !== undefined && (await extrasIntact(outDir, cached)),
    });
    const common = {
      sourceHash,
      settingsHash: encoding,
      mappingVersion: METADATA_MAPPING_VERSION,
      ...fingerprint,
      video: { metadataHash: resolvedMeta.metadataHash, source: resolvedMeta.source },
      facts: resolvedMeta.facts,
      warnings: resolvedMeta.warnings,
    };
    const base = { source, placement, sourceHash, metadata: resolvedMeta.metadata, facts: resolvedMeta.facts, resolved, people: context.people };

    if (decision.action !== "encode" && cached !== undefined) {
      let current = cached;
      if (decision.action === "repair") {
        const repaired = await repairExtras(cached, hash8, context);
        current = {
          ...cached,
          variants: repaired.poster.variants,
          thumbhash: repaired.poster.thumbhash,
          video: repaired.video,
        };
      }
      const relocated = relocateVideo(current, target);
      const photo = assembleVideo({
        ...base,
        size: { width: current.width, height: current.height },
        thumbhash: current.thumbhash,
        variants: relocated.variants,
        video: relocated.video,
      });
      const mode =
        decision.action === "reuse" ? "reused" : decision.action === "refresh-metadata" ? "refreshed" : "repaired";
      return { kind: "ok", photo, entry: { ...common, photo }, mode, moves: relocated.moves };
    }

    const encoded = await encodeVideo(source, sourceHash, hash8, target, context, fingerprint);
    const rendition = encoded.video.sources[0];
    const photo = assembleVideo({
      ...base,
      size: { width: rendition?.width ?? encoded.poster.size.width, height: rendition?.height ?? encoded.poster.size.height },
      thumbhash: encoded.poster.thumbhash,
      variants: encoded.poster.variants,
      video: encoded.video,
    });
    return {
      kind: "ok",
      photo,
      entry: { ...common, photo },
      mode: "processed",
      encodeMs: encoded.encodeMs,
      moves: [],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { kind: "failed", file: source.file, message };
  }
}
