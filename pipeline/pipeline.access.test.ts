import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ACCESS_POLICY_VERSION, chronicleIndexSchema } from "../src/lib/schema.ts";
import type { ChronicleIndex } from "../src/lib/schema.ts";
import { listFiles } from "./fs-utils.ts";
import { defaultDeps, PipelineError, runPipeline } from "./pipeline.ts";
import type { PipelineConfig, PipelineDeps } from "./pipeline.ts";
import type { RawExif } from "./photo-metadata.ts";

/**
 * Access control end to end, with fictitious people: which photos are public, unlisted and
 * private, where their media files are, and that a change of the registry or of a folder's
 * visibility moves the files without encoding anything again.
 */

const silent = { info: () => undefined, verbose: () => undefined };
const SECRET = "tEst-kB7mQ2xVn9Lp4RzC8wYd3JfHs6UaGe5Tq1";
const ADA = "Ada Testova";
const BORIS = "Boris Primerov";

/** Per file name, the tags the fake ExifTool reports. */
const RAW: Record<string, RawExif> = {
  "20260101-plain.jpg": { dateTimeOriginal: "2026:01:01 10:00:00", xmpSubject: ["street"] },
  "20260102-ada.jpg": {
    dateTimeOriginal: "2026:01:02 10:00:00",
    personInImage: [ADA],
    xmpSubject: ["street", ADA],
    regions: [{ name: ADA, type: "Face", x: 0.5, y: 0.5, w: 0.2, h: 0.2 }],
  },
  "20260103-boris.jpg": {
    dateTimeOriginal: "2026:01:03 10:00:00",
    personInImage: [BORIS],
    xmpSubject: [BORIS, "park"],
  },
  "20260104-keyword.jpg": { dateTimeOriginal: "2026:01:04 10:00:00", xmpSubject: ["private", "park"] },
  "20260105-unnamed.jpg": {
    dateTimeOriginal: "2026:01:05 10:00:00",
    regions: [{ type: "Face", x: 0.5, y: 0.5, w: 0.1, h: 0.1 }],
  },
  "20260108-hier-private.jpg": {
    dateTimeOriginal: "2026:01:08 10:00:00",
    xmpSubject: ["park"],
    hierarchicalSubject: ["Status|Private"],
  },
  "20260109-people-parent.jpg": {
    dateTimeOriginal: "2026:01:09 10:00:00",
    hierarchicalSubject: ["People|Stranger Name"],
  },
  "20260110-keyword-person.jpg": {
    dateTimeOriginal: "2026:01:10 10:00:00",
    xmpSubject: [BORIS, "park"],
  },
  "20260111-bad-regions.jpg": { dateTimeOriginal: "2026:01:11 10:00:00", regionsUnreadable: true },
  "20260106-shared.jpg": { dateTimeOriginal: "2026:01:06 10:00:00" },
  "20260107-shared-private.jpg": { dateTimeOriginal: "2026:01:07 10:00:00", xmpSubject: ["private"] },
};

describe("access control in the pipeline", () => {
  let root: string;
  let config: PipelineConfig;
  let encoded: number;

  const deps = (): PipelineDeps => ({
    ...defaultDeps,
    encodeVariant: (file, plan, settings) => {
      encoded += 1;
      return defaultDeps.encodeVariant(file, plan, settings);
    },
    createExifReader: () => ({
      read: async (file): Promise<RawExif> => RAW[file.split("/").at(-1) ?? ""] ?? {},
      close: async () => undefined,
    }),
  });

  const out = (...parts: string[]) => join(root, "out", ...parts);
  const exists = (path: string) =>
    access(path).then(
      () => true,
      () => false,
    );
  const readIndex = async (): Promise<ChronicleIndex> =>
    chronicleIndexSchema.parse(JSON.parse(await readFile(out("index.json"), "utf8")));
  const photoOf = (index: ChronicleIndex, id: string) => {
    const photo = index.photos.find((candidate) => candidate.id === id);
    if (!photo) throw new Error(`no photo ${id}`);
    return photo;
  };

  async function jpeg(path: string): Promise<void> {
    await mkdir(join(path, ".."), { recursive: true });
    await sharp({ create: { width: 96, height: 64, channels: 3, background: { r: 90, g: 90, b: 60 } } })
      .jpeg()
      .toFile(path);
  }

  async function writePeople(text: string): Promise<void> {
    await writeFile(join(root, "content", "people.yaml"), text);
  }

  beforeEach(async () => {
    encoded = 0;
    root = await mkdtemp(join(tmpdir(), "chronicle-access-"));
    const content = join(root, "content");
    for (const name of [
      "20260101-plain",
      "20260102-ada",
      "20260103-boris",
      "20260104-keyword",
      "20260105-unnamed",
      "20260108-hier-private",
      "20260109-people-parent",
      "20260110-keyword-person",
      "20260111-bad-regions",
    ]) {
      await jpeg(join(content, `${name}.jpg`));
    }
    const trip = join(content, "20260106 - Secret Trip");
    await jpeg(join(trip, "20260106-shared.jpg"));
    await jpeg(join(trip, "20260107-shared-private.jpg"));
    await writeFile(
      join(trip, "album.md"),
      "---\ntitle: Secret Trip\nvisibility: unlisted\n---\nBody\n",
    );
    await writePeople(`- name: ${ADA}\n  id: ada\n  public: true\n- name: ${BORIS}\n  id: boris\n`);
    config = {
      contentDir: content,
      outDir: out(),
      force: false,
      concurrency: 2,
      verbose: false,
      secret: SECRET,
    };
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("classifies the ambiguous and hierarchical shapes and lists the photos held for review", async () => {
    const result = await runPipeline(config, silent, deps());
    const index = await readIndex();
    const summary = (id: string) => {
      const photo = photoOf(index, id);
      return [photo.visibility, photo.visibilityReasons, photo.tags];
    };
    expect(summary("20260108-hier-private")).toEqual(["private", ["keyword"], ["park"]]);
    // A person named only by a `People|` keyword is a person: private for the person, not held for review.
    expect(summary("20260109-people-parent")).toEqual(["private", ["person:stranger-name"], []]);
    expect(summary("20260110-keyword-person")).toEqual(["private", ["person:boris"], ["park"]]);
    expect(summary("20260111-bad-regions")).toEqual(["private", ["needs-review"], []]);
    expect(result.access.needsReview).toEqual(["20260111-bad-regions.jpg"]);
  });

  it("classifies every photo and keeps person names out of the tags", async () => {
    const result = await runPipeline(config, silent, deps());
    const index = await readIndex();
    const summary = (id: string) => {
      const photo = photoOf(index, id);
      return [photo.visibility, photo.visibilityReasons, photo.people, photo.tags];
    };
    expect(summary("20260101-plain")).toEqual(["public", [], [], ["street"]]);
    expect(summary("20260102-ada")).toEqual(["public", [], ["ada"], ["street"]]);
    expect(summary("20260103-boris")).toEqual(["private", ["person:boris"], ["boris"], ["park"]]);
    expect(summary("20260104-keyword")).toEqual(["private", ["keyword"], [], ["park"]]);
    expect(summary("20260105-unnamed")).toEqual(["public", [], [], []]);
    expect(photoOf(index, "20260105-unnamed").faces).toEqual([{ x: 0.45, y: 0.45, w: 0.1, h: 0.1 }]);
    expect(photoOf(index, "20260102-ada").faces).toEqual([
      { personId: "ada", x: 0.4, y: 0.4, w: 0.2, h: 0.2 },
    ]);
    expect(summary("20260106-shared")).toEqual(["unlisted", [`album:${index.albums[0]?.id}`], [], []]);
    expect(summary("20260107-shared-private")[0]).toBe("private");
    expect(index.people).toEqual([
      { id: "ada", name: ADA, public: true },
      { id: "boris", name: BORIS, public: false },
      { id: "stranger-name", name: "Stranger Name", public: false },
    ]);
    expect(result.access.counts).toEqual({ public: 3, unlisted: 1, private: 7 });
    expect(result.access.unknownNames).toEqual(["Stranger Name"]);
    expect(result.warnings.join("\n")).toContain("non-public photo(s) left out: 20260107-shared-private");
  });

  it("reports names the registry does not list", async () => {
    await writePeople(`- name: ${ADA}\n  public: true\n`);
    const result = await runPipeline(config, silent, deps());
    expect(result.access.unknownNames).toEqual([BORIS, "Stranger Name"]);
    expect(photoOf(await readIndex(), "20260103-boris").people).toEqual(["boris-primerov"]);
  });

  it("puts each audience's media in its own place and nothing private in the public folder", async () => {
    await runPipeline(config, silent, deps());
    const index = await readIndex();
    const slug = index.albums[0]?.unlistedSlug;
    expect(slug).toMatch(/^[A-Za-z0-9_-]{22}$/);

    const publicFiles = await listFiles(out("media"));
    const privateFiles = await listFiles(out("media-private"));
    for (const photo of index.photos) {
      const names = [...photo.variants.avif, photo.variants.jpeg].map((variant) => variant.path);
      for (const path of names) {
        if (photo.visibility === "public") expect(path).toMatch(/^2026\//);
        if (photo.visibility === "unlisted") expect(path).toMatch(new RegExp(`^u/${slug}/2026/`));
        if (photo.visibility === "private") expect(path).toMatch(/^private\/2026\//);
      }
      const onDisk = [...publicFiles.map((f) => `media/${f}`), ...privateFiles.map((f) => `media-private/${f}`)];
      for (const path of names) {
        const disk = path.startsWith("private/") ? `media-private/${path.slice(8)}` : `media/${path}`;
        expect(onDisk, path).toContain(disk);
      }
    }
    // Not a single private photo's file is below media/.
    for (const photo of index.photos.filter((candidate) => candidate.visibility === "private")) {
      expect(publicFiles.some((file) => file.includes(photo.id))).toBe(false);
    }
    expect(privateFiles.every((file) => /^2026\//.test(file))).toBe(true);
  });

  it("moves files when the registry or the folder changes, without encoding anything again", async () => {
    await runPipeline(config, silent, deps());
    const encodedBefore = encoded;

    // Allow Boris: his photo becomes public and moves from media-private/ to media/.
    await writePeople(`- name: ${ADA}\n  public: true\n- name: ${BORIS}\n  public: true\n`);
    const allowed = await runPipeline(config, silent, deps());
    expect(allowed.processed).toBe(0);
    expect(encoded).toBe(encodedBefore);
    const boris = photoOf(await readIndex(), "20260103-boris");
    expect(boris.visibility).toBe("public");
    for (const variant of boris.variants.avif) {
      expect(variant.path).toMatch(/^2026\//);
      expect(await exists(out("media", variant.path))).toBe(true);
      expect(await exists(out("media-private", variant.path))).toBe(false);
    }

    // Make the unlisted album public: its photo moves from u/<slug>/ to the public folder.
    await writeFile(
      join(config.contentDir, "20260106 - Secret Trip", "album.md"),
      "---\ntitle: Secret Trip\n---\nBody\n",
    );
    await runPipeline(config, silent, deps());
    const shared = photoOf(await readIndex(), "20260106-shared");
    expect(shared.visibility).toBe("public");
    expect((await listFiles(out("media"))).some((file) => file.startsWith("u/"))).toBe(false);
    expect(encoded).toBe(encodedBefore);

    // And back to private by keyword: the files leave media/ again.
    await writeFile(
      join(config.contentDir, "20260106 - Secret Trip", "album.md"),
      "---\ntitle: Secret Trip\nvisibility: private\n---\nBody\n",
    );
    await runPipeline(config, silent, deps());
    const hidden = photoOf(await readIndex(), "20260106-shared");
    expect(hidden.visibility).toBe("private");
    expect((await listFiles(out("media"))).some((file) => file.includes("20260106-shared"))).toBe(false);
    expect(encoded).toBe(encodedBefore);
  });

  it("leaves the media folders as they are when another photo of the run fails, and moves the files in the run that succeeds", async () => {
    await runPipeline(config, silent, deps());
    const indexBefore = await readFile(out("index.json"), "utf8");
    const encodedBefore = encoded;

    // Boris becomes public (a move), but a new source that cannot be read fails the run.
    await writePeople(`- name: ${ADA}\n  public: true\n- name: ${BORIS}\n  public: true\n`);
    const broken = join(config.contentDir, "20260112-broken.jpg");
    await writeFile(broken, "not an image");
    await expect(runPipeline(config, silent, deps())).rejects.toBeInstanceOf(PipelineError);
    expect(await readFile(out("index.json"), "utf8")).toBe(indexBefore);
    const names = (await readIndex()).photos.find((photo) => photo.id === "20260103-boris")?.variants.avif.map((variant) => variant.path.replace(/^private\//, "")) ?? [];
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(await exists(out("media-private", name))).toBe(true);
      expect(await exists(out("media", name))).toBe(false);
    }

    await rm(broken);
    await runPipeline(config, silent, deps());
    for (const name of names) {
      expect(await exists(out("media", name))).toBe(true);
      expect(await exists(out("media-private", name))).toBe(false);
    }
    expect(encoded).toBe(encodedBefore);
    expect(photoOf(await readIndex(), "20260103-boris").visibility).toBe("public");
  });

  it("migrates a cache written before access control by refreshing, not re-encoding", async () => {
    await runPipeline(config, silent, deps());
    const encodedBefore = encoded;
    const path = out("cache.json");
    const cache = JSON.parse(await readFile(path, "utf8")) as {
      entries: Record<string, Record<string, unknown>>;
    };
    for (const entry of Object.values(cache.entries)) {
      entry["mappingVersion"] = 1;
      delete entry["facts"];
    }
    await writeFile(path, JSON.stringify(cache));
    const result = await runPipeline(config, silent, deps());
    expect(result.processed).toBe(0);
    expect(result.refreshed).toBe(11);
    expect(encoded).toBe(encodedBefore);
    expect(result.access.counts.private).toBe(7);
  });

  it("still reads a cache whose photo records have no visibility, without re-encoding", async () => {
    await runPipeline(config, silent, deps());
    const encodedBefore = encoded;
    const path = out("cache.json");
    const cache = JSON.parse(await readFile(path, "utf8")) as {
      entries: Record<string, { photo: Record<string, unknown> }>;
    };
    for (const entry of Object.values(cache.entries)) delete entry.photo["visibility"];
    await writeFile(path, JSON.stringify(cache));
    const result = await runPipeline(config, silent, deps());
    expect(result.processed).toBe(0);
    expect(encoded).toBe(encodedBefore);
    // The index is written with every visibility explicit.
    expect(await readIndex()).toBeDefined();
  });

  it("writes the index and the cache owner-only and the private media folder as 700", async () => {
    await runPipeline(config, silent, deps());
    for (const name of ["index.json", "cache.json"]) {
      expect((await stat(out(name))).mode & 0o777, name).toBe(0o600);
    }
    const root = out("media-private");
    expect((await stat(root)).mode & 0o777).toBe(0o700);
    for (const file of await listFiles(root)) {
      expect((await stat(join(root, file))).mode & 0o777, file).toBe(0o600);
    }
  });

  it("writes an index that the site refuses when it lacks the policy version or a visibility", async () => {
    await runPipeline(config, silent, deps());
    const raw = JSON.parse(await readFile(out("index.json"), "utf8")) as Record<string, unknown>;
    expect(raw["accessPolicy"]).toBe(ACCESS_POLICY_VERSION);
    expect(chronicleIndexSchema.safeParse(raw).success).toBe(true);

    const noPolicy = { ...raw };
    delete noPolicy["accessPolicy"];
    expect(chronicleIndexSchema.safeParse(noPolicy).success).toBe(false);
    expect(chronicleIndexSchema.safeParse({ ...raw, accessPolicy: ACCESS_POLICY_VERSION - 1 }).success).toBe(false);

    for (const key of ["photos", "albums"] as const) {
      const list = (raw[key] as Record<string, unknown>[]).map((entry) => ({ ...entry }));
      delete list[0]?.["visibility"];
      expect(chronicleIndexSchema.safeParse({ ...raw, [key]: list }).success, key).toBe(false);
    }
  });

  it("refuses a weak CHRONICLE_SECRET without printing it", async () => {
    const weak = "hunter2-hunter2-hunter2-hunter2-hunter2";
    const failure = await runPipeline({ ...config, secret: weak }, silent, deps()).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PipelineError);
    expect((failure as PipelineError).message).toContain("too weak");
    expect(JSON.stringify([(failure as PipelineError).message, (failure as PipelineError).details])).not.toContain("hunter2");
    expect(await exists(out("index.json"))).toBe(false);
  });

  it("fails clearly, without printing the secret, when a folder is unlisted and there is no secret", async () => {
    const withoutSecret: PipelineConfig = { ...config };
    delete withoutSecret.secret;
    const failure = await runPipeline(withoutSecret, silent, deps()).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PipelineError);
    expect((failure as PipelineError).message).toContain("CHRONICLE_SECRET");
    expect(await exists(out("index.json"))).toBe(false);
  });

  it("changes every unlisted slug when the secret changes", async () => {
    await runPipeline(config, silent, deps());
    const first = (await readIndex()).albums[0]?.unlistedSlug;
    await runPipeline({ ...config, secret: "aNother-zP5wJ8nQd2LxVc7RbKm4YtHs9UeFg3Ta6" }, silent, deps());
    const index = await readIndex();
    expect(index.albums[0]?.unlistedSlug).not.toBe(first);
    expect(photoOf(index, "20260106-shared").variants.jpeg.path).toContain(index.albums[0]?.unlistedSlug ?? "?");
    // The old slug's folder is pruned.
    expect((await listFiles(out("media"))).filter((file) => file.includes(first ?? "?"))).toEqual([]);
  });
});
