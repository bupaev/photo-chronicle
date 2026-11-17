import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import type { ChronicleIndex, Photo, Variant } from "../src/lib/schema.ts";
import { buildCollections, buildIndex, parseCollections } from "./collections.ts";
import { decideCache, loadCache, variantPaths } from "./cache.ts";
import type { Cache, CacheEntry } from "./cache.ts";
import { createThumbHash, encodeVariant, readSourceInfo } from "./photo-encode.ts";
import { createExifReader } from "./exif-reader.ts";
import type { ExifReader } from "./exif-reader.ts";
import { pruneMedia, writeFileAtomic } from "./fs-utils.ts";
import { hashSource } from "./hash.ts";
import { METADATA_MAPPING_VERSION, mapMetadata } from "./photo-metadata.ts";
import type { MappingResult } from "./photo-metadata.ts";
import { mapPool } from "./pool.ts";
import { variantPath } from "../src/lib/media-spec.ts";
import { findDuplicateAlbumIds, findDuplicateIds, scanContentRoot } from "./scan.ts";
import type { SourcePhoto } from "./scan.ts";
import {
  ENCODING_SETTINGS,
  hashSettings,
  planVariants,
  serializeSettings,
  variantExtension,
} from "./photo-variants.ts";
import type { VariantPlan } from "./photo-variants.ts";

export type PipelineConfig = {
  contentDir: string;
  outDir: string;
  force: boolean;
  concurrency: number;
  verbose: boolean;
};

export type Logger = {
  info: (message: string) => void;
  verbose: (message: string) => void;
};

export type PipelineResult = {
  index: ChronicleIndex;
  processed: number;
  reused: number;
  /** Photos whose metadata was re-read because the mapping changed; media untouched. */
  refreshed: number;
  removed: number;
  removedFiles: number;
  warnings: string[];
  elapsedMs: number;
};

/** A hard error: the run stops and nothing is written to index.json. */
export class PipelineError extends Error {
  readonly details: string[];
  constructor(message: string, details: string[] = []) {
    super(message);
    this.name = "PipelineError";
    this.details = details;
  }
}

type PhotoOutcome =
  | {
      kind: "ok";
      photo: Photo;
      entry: CacheEntry;
      mode: "processed" | "reused" | "refreshed";
    }
  | { kind: "failed"; file: string; message: string };

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function allExist(root: string, paths: readonly string[]): Promise<boolean> {
  const checks = await Promise.all(paths.map((path) => fileExists(join(root, path))));
  return checks.every(Boolean);
}

async function encodeAndWrite(
  source: SourcePhoto,
  plan: VariantPlan,
  year: string,
  hash8: string,
  mediaDir: string,
): Promise<Variant> {
  const data = await encodeVariant(source.absolutePath, plan);
  const path = variantPath(
    year,
    source.id,
    plan.longEdge,
    hash8,
    variantExtension(plan.format),
  );
  await writeFileAtomic(join(mediaDir, path), data);
  return { width: plan.width, height: plan.height, path, bytes: data.length };
}

/** Where a photo's folder is published: a public album, a story, or nowhere. */
type Placement = { albumId: string | null; storyId: string | null };

const NO_PLACEMENT: Placement = { albumId: null, storyId: null };

function storyField(placement: Placement): { storyId?: string } {
  return placement.storyId === null ? {} : { storyId: placement.storyId };
}

/** Re-applies folder membership to a cached photo; the encoded media is untouched. */
function withPlacement(photo: Photo, file: string, placement: Placement): Photo {
  const rest: Photo = { ...photo, file, albumId: placement.albumId };
  delete rest.storyId;
  return { ...rest, ...storyField(placement) };
}

type Processed = { photo: Photo; warnings: string[] };

async function readMetadata(
  source: SourcePhoto,
  exif: ExifReader,
): Promise<MappingResult> {
  const mapped = mapMetadata(await exif.read(source.absolutePath), source.fileName);
  if (!mapped) {
    throw new Error(
      "no capture time in EXIF and no YYYYMMDD date prefix in the file name",
    );
  }
  return mapped;
}

async function processPhoto(
  source: SourcePhoto,
  placement: Placement,
  sourceHash: string,
  hash8: string,
  mapped: MappingResult,
  mediaDir: string,
): Promise<Processed> {
  const size = await readSourceInfo(source.absolutePath);
  const plans = planVariants(size.width, size.height);
  const year = mapped.metadata.takenAt.slice(0, 4);
  const [thumbhash, avif, jpeg] = await Promise.all([
    createThumbHash(source.absolutePath),
    Promise.all(
      plans.avif.map((plan) => encodeAndWrite(source, plan, year, hash8, mediaDir)),
    ),
    encodeAndWrite(source, plans.jpeg, year, hash8, mediaDir),
  ]);
  const photo: Photo = {
    id: source.id,
    file: source.file,
    albumId: placement.albumId,
    ...storyField(placement),
    width: size.width,
    height: size.height,
    aspectRatio: size.width / size.height,
    ...mapped.metadata,
    thumbhash,
    sourceHash,
    variants: { avif, jpeg },
  };
  return { photo, warnings: mapped.warnings };
}

export async function runPipeline(
  config: PipelineConfig,
  log: Logger,
): Promise<PipelineResult> {
  const startedAt = Date.now();
  const mediaDir = join(config.outDir, "media");
  const settingsJson = serializeSettings(ENCODING_SETTINGS);
  const settingsHash = hashSettings(ENCODING_SETTINGS);

  const scan = await scanContentRoot(config.contentDir);

  const sources = await Promise.all(
    scan.albumFolders.flatMap((folder) =>
      folder.markdownFile === null
        ? []
        : [
            readFile(
              join(config.contentDir, folder.dirName, folder.markdownFile),
              "utf8",
            ).then((text) => ({ folder, text })),
          ],
    ),
  );
  const parsed = parseCollections(sources);
  if (parsed.errors.length > 0) {
    throw new PipelineError("Invalid album markdown, nothing was written", parsed.errors);
  }

  const duplicates = [
    ...findDuplicateIds(scan.photos).map(
      (d) => `Duplicate photo id "${d.id}": ${d.files.join(" and ")}`,
    ),
    ...findDuplicateAlbumIds(parsed.collections).map(
      (d) => `Duplicate album id "${d.id}": ${d.files.join(" and ")}`,
    ),
  ];
  if (duplicates.length > 0) {
    throw new PipelineError("Duplicate ids found, nothing was written", duplicates);
  }
  const albumCount = parsed.collections.filter((c) => c.kind === "album").length;
  log.info(
    `Found ${scan.photos.length} photos, ${albumCount} albums and ${parsed.collections.length - albumCount} stories in ${config.contentDir}`,
  );

  const cachePath = join(config.outDir, "cache.json");
  const cache = await loadCache(cachePath);
  const placementByDir = new Map<string, Placement>(
    parsed.collections.map((collection) => [
      collection.dirName,
      collection.kind === "album"
        ? { albumId: collection.id, storyId: null }
        : { albumId: null, storyId: collection.id },
    ]),
  );
  const exif = createExifReader();
  let finished = 0;

  async function handlePhoto(source: SourcePhoto): Promise<PhotoOutcome> {
    try {
      const placement =
        source.dirName === null
          ? NO_PLACEMENT
          : (placementByDir.get(source.dirName) ?? NO_PLACEMENT);
      const { sourceHash, hash8 } = await hashSource(source.absolutePath, settingsJson);
      const entry = cache.entries[source.id];
      const decision = decideCache({
        entry,
        sourceHash,
        settingsHash,
        mappingVersion: METADATA_MAPPING_VERSION,
        force: config.force,
        mediaPresent: entry ? await allExist(mediaDir, variantPaths(entry.photo)) : false,
      });
      const common = {
        sourceHash,
        settingsHash,
        mappingVersion: METADATA_MAPPING_VERSION,
      };

      if (decision.action === "reuse" && entry) {
        const photo = withPlacement(entry.photo, source.file, placement);
        return { kind: "ok", photo, entry: { ...entry, photo }, mode: "reused" };
      }

      const mapped = await readMetadata(source, exif);
      if (decision.action === "refresh-metadata" && entry) {
        const { id, width, height, aspectRatio, thumbhash, variants } = entry.photo;
        const photo: Photo = {
          id,
          file: source.file,
          albumId: placement.albumId,
          ...storyField(placement),
          width,
          height,
          aspectRatio,
          ...mapped.metadata,
          thumbhash,
          sourceHash,
          variants,
        };
        return {
          kind: "ok",
          photo,
          entry: { ...common, photo, warnings: mapped.warnings },
          mode: "refreshed",
        };
      }

      const { photo, warnings } = await processPhoto(
        source,
        placement,
        sourceHash,
        hash8,
        mapped,
        mediaDir,
      );
      return {
        kind: "ok",
        photo,
        entry: { ...common, photo, warnings },
        mode: "processed",
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { kind: "failed", file: source.file, message };
    }
  }

  const outcomes: PhotoOutcome[] = [];
  try {
    outcomes.push(
      ...(await mapPool(scan.photos, config.concurrency, async (source) => {
        const outcome = await handlePhoto(source);
        finished += 1;
        if (outcome.kind === "failed")
          log.info(
            `[${finished}/${scan.photos.length}] FAILED ${source.file}: ${outcome.message}`,
          );
        else if (config.verbose) {
          log.verbose(
            `[${finished}/${scan.photos.length}] ${outcome.mode.padEnd(9)} ${source.file}`,
          );
        } else if (finished % 10 === 0 || finished === scan.photos.length) {
          log.info(`  ${finished}/${scan.photos.length}`);
        }
        return outcome;
      })),
    );
  } finally {
    await exif.close();
  }

  const failures = outcomes.flatMap((outcome) =>
    outcome.kind === "failed" ? [outcome] : [],
  );
  const successes = outcomes.flatMap((outcome) =>
    outcome.kind === "ok" ? [outcome] : [],
  );

  const newCache: Cache = {
    version: 1,
    entries: Object.fromEntries(successes.map((s) => [s.photo.id, s.entry])),
  };
  await writeFileAtomic(cachePath, `${JSON.stringify(newCache)}\n`);

  if (failures.length > 0) {
    throw new PipelineError(
      `${failures.length} photo(s) failed; index.json was not updated`,
      failures.map((f) => `${f.file}: ${f.message}`),
    );
  }

  const photos = successes.map((s) => s.photo);
  const photosByDir = new Map<string, Photo[]>();
  const photoById = new Map(photos.map((photo) => [photo.id, photo]));
  for (const source of scan.photos) {
    const photo = photoById.get(source.id);
    if (source.dirName === null || !photo || !placementByDir.has(source.dirName))
      continue;
    photosByDir.set(source.dirName, [...(photosByDir.get(source.dirName) ?? []), photo]);
  }
  const built = buildCollections(parsed.collections, photosByDir);
  const index = chronicleIndexSchema.parse(
    buildIndex(photos, built.albums, built.stories),
  );

  const warnings = [
    ...scan.warnings,
    ...parsed.warnings,
    ...built.warnings,
    ...built.empty.map(
      (collection) => `${collection.dirName}: folder contains no photos, skipped`,
    ),
    ...successes.flatMap((s) => s.entry.warnings),
  ];

  await writeFileAtomic(
    join(config.outDir, "index.json"),
    `${JSON.stringify(index, null, 2)}\n`,
  );

  const keep = new Set(photos.flatMap((photo) => variantPaths(photo)));
  const pruned = await pruneMedia(mediaDir, keep);
  const removed = Object.keys(cache.entries).filter(
    (id) => !(id in newCache.entries),
  ).length;

  return {
    index,
    processed: successes.filter((s) => s.mode === "processed").length,
    reused: successes.filter((s) => s.mode === "reused").length,
    refreshed: successes.filter((s) => s.mode === "refreshed").length,
    removed,
    removedFiles: pruned.removedFiles.length,
    warnings,
    elapsedMs: Date.now() - startedAt,
  };
}
