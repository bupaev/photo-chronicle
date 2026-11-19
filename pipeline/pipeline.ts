import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { artifactsOf, mediaDiskPath } from "../src/lib/media-spec.ts";
import type { Visibility } from "../src/lib/media-spec.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import type { ChronicleIndex, Person, Photo } from "../src/lib/schema.ts";
import { auditCollections } from "./audit.ts";
import { buildCollections, buildIndex, parseCollections } from "./collections.ts";
import type { ParsedCollection } from "./collections.ts";
import { loadCache } from "./cache.ts";
import type { Cache } from "./cache.ts";
import { createExifReader } from "./exif-reader.ts";
import type { ExifReader } from "./exif-reader.ts";
import { pruneMedia, restrictTree, writeFileAtomic } from "./fs-utils.ts";
import { loadPeople, normalizeName, PeopleError } from "./people.ts";
import type { PeopleRegistry } from "./people.ts";
import { unlistedSecretProblem } from "./secret.ts";
import { NEEDS_REVIEW, unlistedSlug } from "./visibility.ts";
import { hashSource } from "./hash.ts";
import { createThumbHash, encodeDownload, encodeVariant, readSourceInfo } from "./photo-encode.ts";
import { ENCODING_SETTINGS, hashSettings, serializeSettings } from "./photo-variants.ts";
import type { EncodingSettings } from "./photo-variants.ts";
import { NO_PLACEMENT, processPhoto } from "./photo-step.ts";
import { applyMoves } from "./photo-step.ts";
import type { PhotoContext, PhotoDeps, PhotoOutcome, Placement } from "./photo-step.ts";
import { mapPool } from "./pool.ts";
import { LightroomCatalogError, openLightroomCatalogs } from "./lightroom-catalog.ts";
import type { LightroomCatalogs } from "./lightroom-catalog.ts";
import { processVideo } from "./video-step.ts";
import type { VideoContext, VideoRuntime } from "./video-step.ts";
import { encodingIdentity } from "./video-plan.ts";
import { checkVideoTools } from "./video-tools.ts";
import { createTagAuditor } from "./video-validate.ts";
import type { TakenAtInput } from "./video-taken-at.ts";
import { findDuplicateAlbumIds, findDuplicateIds, scanContentRoot } from "./scan.ts";
import type { SourcePhoto } from "./scan.ts";

export type PipelineConfig = {
  contentDir: string;
  outDir: string;
  force: boolean;
  concurrency: number;
  verbose: boolean;
  /** The people registry; `<contentDir>/people.yaml` when absent (a missing file is an empty registry). */
  peopleFile?: string;
  /** `CHRONICLE_SECRET`: the key of the unlisted slugs. Never logged. */
  secret?: string;
  /** `CHRONICLE_LIGHTROOM_CATALOGS`: the root of the Lightroom catalogues, for the metadata of videos. Optional. */
  lightroomCatalogs?: string;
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
  encodeDownload,
  createExifReader,
};

type OkOutcome = Extract<PhotoOutcome, { kind: "ok" }>;

function videoReport(successes: readonly OkOutcome[]): VideoReport {
  const videos = successes.filter((s) => s.photo.kind === "video");
  const count = (mode: OkOutcome["mode"]) => videos.filter((s) => s.mode === mode).length;
  return {
    total: videos.length,
    encoded: count("processed"),
    reused: count("reused"),
    refreshed: count("refreshed"),
    repaired: count("repaired"),
    encodeMs: videos.reduce((sum, s) => sum + (s.encodeMs ?? 0), 0),
    needsReview: videos
      .filter((s) => s.photo.visibilityReasons.includes(NEEDS_REVIEW))
      .map((s) => s.photo.file)
      .sort(),
  };
}

/** What the owner needs to see after a run about who may see what (printed to the console only). */
type AccessReport = {
  counts: Record<Visibility, number>;
  /** Names found in photos that `people.yaml` does not list, so that they can be added. */
  unknownNames: string[];
  /** Source files held back as private because their metadata is ambiguous (`needs-review`). */
  needsReview: string[];
};

/** What a run did with videos; all zero when the content root has none. */
type VideoReport = {
  total: number;
  encoded: number;
  reused: number;
  refreshed: number;
  repaired: number;
  /** Time spent encoding (rendition, poster and sprite) in this run. */
  encodeMs: number;
  /** Source files held back as private because no Lightroom catalogue could vouch for them. */
  needsReview: string[];
};

export type PipelineResult = {
  index: ChronicleIndex;
  access: AccessReport;
  videos: VideoReport;
  processed: number;
  reused: number;
  /** Photos whose metadata was re-read because the mapping changed; media untouched. */
  refreshed: number;
  /** Photos reused from the cache whose download was made now (the cache predates it, or its settings changed); no variant encoded. */
  repaired: number;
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

/** The files of one root from a list of `media/…` and `media-private/…` disk paths, relative to it. */
function inRoot(root: "media" | "media-private") {
  return (diskPath: string): string[] =>
    diskPath.startsWith(`${root}/`) ? [diskPath.slice(root.length + 1)] : [];
}

function accessReport(
  photos: readonly Photo[],
  facts: readonly { id: string; names: string[] }[],
  registry: PeopleRegistry,
): AccessReport {
  const counts: Record<Visibility, number> = { public: 0, unlisted: 0, private: 0 };
  for (const photo of photos) counts[photo.visibility] += 1;
  const unknown = new Map<string, string>();
  for (const { names } of facts) {
    for (const name of names) {
      if (!registry.find(name)) unknown.set(normalizeName(name), name);
    }
  }
  return {
    counts,
    needsReview: photos
      .filter((photo) => photo.visibilityReasons.includes(NEEDS_REVIEW))
      .map((photo) => photo.file)
      .sort(),
    unknownNames: [...unknown.values()].sort((a, b) => a.localeCompare(b)),
  };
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
    ...findDuplicateIds([...scan.photos, ...scan.videos]).map(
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
    collections.map((collection) => {
      const container = {
        kind: collection.kind,
        id: collection.id,
        visibility: collection.visibility,
        ...(collection.unlistedSlug === undefined ? {} : { unlistedSlug: collection.unlistedSlug }),
      };
      return [
        collection.dirName,
        collection.kind === "album"
          ? { albumId: collection.id, container }
          : { albumId: null, storyId: collection.id, container },
      ];
    }),
  );
}

/** Gives every unlisted collection its slug; without the secret that is an error, not a guess. */
function withUnlistedSlugs(
  collections: readonly ParsedCollection[],
  secret: string | undefined,
): ParsedCollection[] {
  const unlisted = collections.filter((collection) => collection.visibility === "unlisted");
  if (unlisted.length > 0 && !secret) {
    throw new PipelineError(
      "CHRONICLE_SECRET is not set, but some folders are unlisted; nothing was written",
      [
        "Set CHRONICLE_SECRET in .env (see .env.example): the unlisted links are derived from it.",
        ...unlisted.map((collection) => `unlisted: ${collection.dirName}`),
      ],
    );
  }
  const problem = unlisted.length > 0 && secret ? unlistedSecretProblem(secret) : undefined;
  if (problem !== undefined) {
    throw new PipelineError(`CHRONICLE_SECRET is too weak (${problem}); nothing was written`, [
      "Make a key with `pnpm secret:new` and set it in .env: the unlisted links are derived from it.",
    ]);
  }
  return collections.map((collection) =>
    collection.visibility === "unlisted" && secret
      ? { ...collection, unlistedSlug: unlistedSlug(secret, collection.id) }
      : collection,
  );
}

/** Every person found in the photos or listed in the registry, once per id. */
function peopleIndex(photos: readonly { names: string[] }[], registry: PeopleRegistry): Person[] {
  const byId = new Map<string, Person>();
  for (const entry of registry.entries) byId.set(entry.id, entry);
  for (const { names } of photos) {
    for (const name of names) {
      const id = registry.idOf(name);
      const known = byId.get(id);
      if (known && normalizeName(known.name) !== normalizeName(name)) {
        throw new PeopleError(
          `Two different names get the id "${id}": "${known.name}" and "${name}"; give one of them an id in people.yaml`,
        );
      }
      if (!known) byId.set(id, { id, name, public: registry.isAllowed(name) });
    }
  }
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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


/** Stands in for the catalogues when the root cannot be read (a drive that is not mounted): every lookup is "unavailable". */
function unreadableCatalogues(reason: string): LightroomCatalogs {
  return {
    entries: [],
    lookupVideo: () => ({ status: "unavailable", catalogue: "root", reason }),
    close: () => undefined,
  };
}

/**
 * Prepares the video work: checks ffmpeg (a clear error when it is missing or lacks an encoder), opens the
 * Lightroom catalogues (lazily read, closed by `closeVideos`) and the tag auditor. Only called when the
 * content root has videos.
 */
async function startVideos(
  config: PipelineConfig,
  log: Logger,
  neighbours: VideoRuntime["neighbours"],
): Promise<VideoRuntime> {
  const tools = await checkVideoTools().catch((error: unknown) => {
    throw new PipelineError(
      `Cannot process videos: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  let catalogues: LightroomCatalogs | undefined;
  if (config.lightroomCatalogs !== undefined) {
    try {
      catalogues = openLightroomCatalogs(config.lightroomCatalogs, {
        contentDir: config.contentDir,
        log: (message) => log.info(message),
      });
    } catch (error) {
      if (!(error instanceof LightroomCatalogError)) throw error;
      log.info(`Lightroom catalogues: ${error.message}`);
      catalogues = unreadableCatalogues(error.message);
    }
  } else {
    log.info("CHRONICLE_LIGHTROOM_CATALOGS is not set: videos without cached catalogue values stay private (needs-review)");
  }
  return {
    tools,
    identity: encodingIdentity(tools.ffmpegVersion),
    auditor: createTagAuditor(),
    catalogues,
    neighbours,
    now: new Date(),
    tempDir: join(config.outDir, ".video-tmp"),
    info: (message) => log.info(message),
  };
}

async function closeVideos(runtime: VideoRuntime): Promise<void> {
  runtime.catalogues?.close();
  await runtime.auditor.close();
  await rm(runtime.tempDir, { recursive: true, force: true });
}

/** Videos one at a time (ffmpeg uses every core), with progress lines. */
async function processVideos(
  videos: readonly SourcePhoto[],
  placements: ReadonlyMap<string, Placement>,
  context: VideoContext,
  log: Logger,
): Promise<PhotoOutcome[]> {
  const outcomes: PhotoOutcome[] = [];
  for (const [index, source] of videos.entries()) {
    const placement =
      source.dirName === null ? NO_PLACEMENT : (placements.get(source.dirName) ?? NO_PLACEMENT);
    const outcome = await processVideo(source, placement, context);
    const progress = `[video ${index + 1}/${videos.length}]`;
    if (outcome.kind === "failed") log.info(`${progress} FAILED ${source.file}: ${outcome.message}`);
    else log.info(`${progress} ${outcome.mode.padEnd(9)} ${source.file}${outcome.encodeMs === undefined ? "" : ` (${(outcome.encodeMs / 1000).toFixed(1)} s)`}`);
    outcomes.push(outcome);
  }
  return outcomes;
}

/** `takenAt` and `utcOffset` of the successful photos of each folder, for a video's capture offset. */
function neighbourLookup(
  sources: readonly SourcePhoto[],
  outcomes: readonly PhotoOutcome[],
): VideoRuntime["neighbours"] {
  const dirOf = new Map(sources.map((source) => [source.id, source.dirName]));
  const byDir = new Map<string | null, TakenAtInput["neighbours"][number][]>();
  for (const outcome of outcomes) {
    if (outcome.kind !== "ok" || outcome.photo.kind !== "photo") continue;
    const dir = dirOf.get(outcome.photo.id) ?? null;
    byDir.set(dir, [
      ...(byDir.get(dir) ?? []),
      { takenAt: outcome.photo.takenAt, utcOffset: outcome.photo.utcOffset },
    ]);
  }
  return (dirName) => byDir.get(dirName) ?? [];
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
  const loaded = await loadCollections(config.contentDir, scan);
  const parsed = { ...loaded, collections: withUnlistedSlugs(loaded.collections, config.secret) };
  const people = await loadPeople(config.peopleFile ?? join(config.contentDir, "people.yaml")).catch(
    (error: unknown) => {
      if (error instanceof PeopleError) throw new PipelineError(error.message);
      throw error;
    },
  );
  const albumCount = parsed.collections.filter((c) => c.kind === "album").length;
  log.info(
    `Found ${scan.photos.length} photos, ${scan.videos.length} videos, ${albumCount} albums and ${parsed.collections.length - albumCount} stories in ${config.contentDir}`,
  );
  for (const info of scan.infos) log.info(info);

  const cachePath = join(config.outDir, "cache.json");
  const cache = await loadCache(cachePath);
  const placements = placementsByDir(parsed.collections);
  const exif = deps.createExifReader();
  const context: PhotoContext = {
    outDir: config.outDir,
    people,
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
    const photoOutcomes = await processPhotos(scan.photos, placements, context, config, log);
    outcomes = photoOutcomes;
    if (scan.videos.length > 0) {
      const runtime = await startVideos(config, log, neighbourLookup(scan.photos, photoOutcomes));
      try {
        const videoOutcomes = await processVideos(
          scan.videos,
          placements,
          { ...context, runtime },
          log,
        );
        outcomes = [...photoOutcomes, ...videoOutcomes];
      } finally {
        await closeVideos(runtime);
      }
    }
  } finally {
    await exif.close();
  }

  const failures: Extract<PhotoOutcome, { kind: "failed" }>[] = outcomes.flatMap((outcome) =>
    outcome.kind === "failed" ? [outcome] : [],
  );
  const successes = outcomes.flatMap((outcome) =>
    outcome.kind === "ok" ? [outcome] : [],
  );

  // Written even when photos failed, so that the successful work is not redone. A photo whose files still
  // have to be renamed (its visibility or year changed) keeps its previous cache entry when the run fails:
  // the files have not moved, and the entry must keep describing where they are.
  const entries: Cache["entries"] = {};
  const keepPrevious = (id: string): void => {
    const before = cache.entries[id];
    if (before === undefined) delete entries[id];
    else entries[id] = before;
  };
  for (const s of successes) {
    entries[s.photo.id] = s.entry;
    if (failures.length > 0 && s.moves.length > 0) keepPrevious(s.photo.id);
  }
  if (failures.length === 0) {
    // Every photo succeeded: only now are the files that changed side or year moved, right before the index.
    // An item whose files cannot all be found fails on its own, before any of its files is renamed.
    for (const success of successes) {
      try {
        await applyMoves(config.outDir, success.moves);
      } catch (error) {
        failures.push({
          kind: "failed",
          file: success.photo.file,
          message: error instanceof Error ? error.message : String(error),
        });
        keepPrevious(success.photo.id);
      }
    }
  }
  const newCache: Cache = { version: 1, entries };
  await writeFileAtomic(cachePath, `${JSON.stringify(newCache)}\n`, { mode: 0o600 });

  if (failures.length > 0) {
    throw new PipelineError(
      `${failures.length} photo(s) or video(s) failed; index.json was not updated`,
      failures.map((f) => `${f.file}: ${f.message}`),
    );
  }

  const photos = successes.map((s) => s.photo);
  const photosByDir = new Map<string, Photo[]>();
  const photoById = new Map(photos.map((photo) => [photo.id, photo]));
  for (const source of [...scan.photos, ...scan.videos]) {
    const photo = photoById.get(source.id);
    if (source.dirName === null || !photo || !placements.has(source.dirName)) continue;
    photosByDir.set(source.dirName, [...(photosByDir.get(source.dirName) ?? []), photo]);
  }
  const built = buildCollections(parsed.collections, photosByDir);
  const facts = successes.flatMap((s) => (s.entry.facts ? [{ id: s.photo.id, ...s.entry.facts }] : []));
  const index = chronicleIndexSchema.parse(
    buildIndex(photos, built.albums, built.stories, (() => {
      try {
        return peopleIndex(facts, people);
      } catch (error) {
        if (error instanceof PeopleError) throw new PipelineError(error.message);
        throw error;
      }
    })()),
  );

  const warnings = [
    ...scan.warnings,
    ...parsed.warnings,
    ...built.warnings,
    ...built.empty.map(
      (collection) => `${collection.dirName}: folder contains no photos, skipped`,
    ),
    ...auditCollections(index),
    ...successes.flatMap((s) => s.entry.warnings),
  ];

  await writeFileAtomic(
    join(config.outDir, "index.json"),
    `${JSON.stringify(index, null, 2)}\n`,
    { mode: 0o600 },
  );

  // Each root is pruned on its own; a file is kept only in the root its photo's visibility names.
  const keepPaths = photos.flatMap((photo) =>
    artifactsOf(photo).map((artifact) => mediaDiskPath(artifact.path)),
  );
  const pruned = [
    await pruneMedia(join(config.outDir, "media"), new Set(keepPaths.flatMap(inRoot("media")))),
    await pruneMedia(
      join(config.outDir, "media-private"),
      new Set(keepPaths.flatMap(inRoot("media-private"))),
    ),
  ];
  await restrictTree(join(config.outDir, "media-private"));
  const removed = Object.keys(cache.entries).filter(
    (id) => !(id in newCache.entries),
  ).length;

  const photoSuccesses = successes.filter((s) => s.photo.kind === "photo");
  return {
    index,
    access: accessReport(photos, facts, people),
    videos: videoReport(successes),
    processed: photoSuccesses.filter((s) => s.mode === "processed").length,
    reused: photoSuccesses.filter((s) => s.mode === "reused").length,
    refreshed: photoSuccesses.filter((s) => s.mode === "refreshed").length,
    repaired: photoSuccesses.filter((s) => s.mode === "repaired").length,
    removed,
    removedFiles: pruned.reduce((sum, result) => sum + result.removedFiles.length, 0),
    warnings,
    elapsedMs: Date.now() - startedAt,
  };
}
