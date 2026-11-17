import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import type { ChronicleIndex, Photo } from "../src/lib/schema.ts";
import { buildCollections, buildIndex, parseCollections } from "./collections.ts";
import type { ParsedCollection } from "./collections.ts";
import { loadCache, variantPaths } from "./cache.ts";
import type { Cache } from "./cache.ts";
import { createExifReader } from "./exif-reader.ts";
import type { ExifReader } from "./exif-reader.ts";
import { pruneMedia, writeFileAtomic } from "./fs-utils.ts";
import { hashSource } from "./hash.ts";
import { createThumbHash, encodeVariant, readSourceInfo } from "./photo-encode.ts";
import { ENCODING_SETTINGS, hashSettings, serializeSettings } from "./photo-variants.ts";
import type { EncodingSettings } from "./photo-variants.ts";
import { NO_PLACEMENT, processPhoto } from "./photo-step.ts";
import type { PhotoContext, PhotoDeps, PhotoOutcome, Placement } from "./photo-step.ts";
import { mapPool } from "./pool.ts";
import { findDuplicateAlbumIds, findDuplicateIds, scanContentRoot } from "./scan.ts";
import type { SourcePhoto } from "./scan.ts";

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

/** The settings and collaborators of a run; tests pass substitutes, the CLI the defaults. */
export type PipelineDeps = PhotoDeps & {
  settings: EncodingSettings;
  createExifReader: () => ExifReader;
};

export const defaultDeps: PipelineDeps = {
  settings: ENCODING_SETTINGS,
  hashSource,
  readSourceInfo,
  createThumbHash,
  encodeVariant,
  createExifReader,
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

type Scan = Awaited<ReturnType<typeof scanContentRoot>>;

/** Reads and parses the album markdown; invalid markdown and duplicate ids stop the run. */
async function loadCollections(
  contentDir: string,
  scan: Scan,
): Promise<ReturnType<typeof parseCollections>> {
  const sources = await Promise.all(
    scan.albumFolders.flatMap((folder) =>
      folder.markdownFile === null
        ? []
        : [
            readFile(join(contentDir, folder.dirName, folder.markdownFile), "utf8").then(
              (text) => ({ folder, text }),
            ),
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
  return parsed;
}

function placementsByDir(collections: readonly ParsedCollection[]): Map<string, Placement> {
  return new Map(
    collections.map((collection) => [
      collection.dirName,
      collection.kind === "album"
        ? { albumId: collection.id }
        : { albumId: null, storyId: collection.id },
    ]),
  );
}

/** Runs every photo through `processPhoto` with a bounded pool, logging progress. */
async function processPhotos(
  photos: readonly SourcePhoto[],
  placements: ReadonlyMap<string, Placement>,
  context: PhotoContext,
  config: PipelineConfig,
  log: Logger,
): Promise<PhotoOutcome[]> {
  let finished = 0;
  return mapPool(photos, config.concurrency, async (source) => {
    const placement =
      source.dirName === null
        ? NO_PLACEMENT
        : (placements.get(source.dirName) ?? NO_PLACEMENT);
    const outcome = await processPhoto(source, placement, context);
    finished += 1;
    const progress = `[${finished}/${photos.length}]`;
    if (outcome.kind === "failed") {
      log.info(`${progress} FAILED ${source.file}: ${outcome.message}`);
    } else if (config.verbose) {
      log.verbose(`${progress} ${outcome.mode.padEnd(9)} ${source.file}`);
    } else if (finished % 10 === 0 || finished === photos.length) {
      log.info(`  ${finished}/${photos.length}`);
    }
    return outcome;
  });
}

/**
 * One run: scan the content root, parse the collections, process the photos, write the cache,
 * build and write the index, prune stale media. Orchestration only; the per-photo work is in
 * `photo-step.ts`.
 *
 * Failure semantics: broken markdown or duplicate ids stop the run before anything is written. A
 * photo that fails does not stop the others, and `cache.json` is written even then, so the work
 * of every photo that succeeded is kept. The failed photo gets no cache entry (a stale one could
 * otherwise be trusted next time), and `index.json` is not touched until a run has no failures.
 */
export async function runPipeline(
  config: PipelineConfig,
  log: Logger,
  deps: PipelineDeps = defaultDeps,
): Promise<PipelineResult> {
  const startedAt = Date.now();
  const scan = await scanContentRoot(config.contentDir);
  const parsed = await loadCollections(config.contentDir, scan);
  const albumCount = parsed.collections.filter((c) => c.kind === "album").length;
  log.info(
    `Found ${scan.photos.length} photos, ${albumCount} albums and ${parsed.collections.length - albumCount} stories in ${config.contentDir}`,
  );

  const cachePath = join(config.outDir, "cache.json");
  const cache = await loadCache(cachePath);
  const placements = placementsByDir(parsed.collections);
  const exif = deps.createExifReader();
  const context: PhotoContext = {
    mediaDir: join(config.outDir, "media"),
    settings: deps.settings,
    settingsJson: serializeSettings(deps.settings),
    settingsHash: hashSettings(deps.settings),
    force: config.force,
    cache,
    exif,
    deps,
  };
  let outcomes: PhotoOutcome[];
  try {
    outcomes = await processPhotos(scan.photos, placements, context, config, log);
  } finally {
    await exif.close();
  }

  const failures = outcomes.flatMap((outcome) =>
    outcome.kind === "failed" ? [outcome] : [],
  );
  const successes = outcomes.flatMap((outcome) =>
    outcome.kind === "ok" ? [outcome] : [],
  );

  // Written even when photos failed, so that the successful work is not redone.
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
    if (source.dirName === null || !photo || !placements.has(source.dirName)) continue;
    photosByDir.set(source.dirName, [...(photosByDir.get(source.dirName) ?? []), photo]);
  }
  const built = buildCollections(parsed.collections, photosByDir);
  const index = chronicleIndexSchema.parse(buildIndex(photos, built.albums, built.stories));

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
  const pruned = await pruneMedia(context.mediaDir, keep);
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
