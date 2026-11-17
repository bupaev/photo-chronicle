/**
 * The synthetic content set of the end-to-end tests, described once. `build-content.ts` turns this
 * description into JPEG files with metadata and markdown; the specs import the same module for
 * every expected id, title, count and query, so no literal about the content is repeated.
 *
 * Everything is derived from the photo number with a seeded generator: the set is the same on
 * every machine and every run. Pure data and functions: no Node, no Playwright, no sharp.
 */

export type FixtureCamera = { make: string; model: string; lens: string };

export type FixturePhoto = {
  /** 1-based; also the number drawn into the image. */
  n: number;
  /** Lowercased file name without extension: the photo id and its URL segment. */
  id: string;
  file: string;
  /** Folder key in `folders`, or null for a photo in the content root. */
  folder: FolderKey | null;
  /** Local capture time, `YYYY-MM-DDTHH:MM:SS`. */
  takenAt: string;
  width: number;
  height: number;
  title?: string;
  description?: string;
  tags: string[];
  gps?: { lat: number; lon: number };
  city?: string;
  country?: string;
  camera: FixtureCamera;
};

export type FolderKey = "berlin" | "evening" | "cafe" | "lisbon" | "untitled";

export type FixtureFolder = {
  /** Directory name in the content root. */
  dirName: string;
  /** Markdown file under `e2e/fixtures/markdown`; null for a folder without markdown. */
  markdown: string | null;
  /** What the pipeline makes of the folder; null for a folder that stays unpublished. */
  collection: { kind: "album" | "story"; type: "event" | "place" | "story"; id: string; title: string } | null;
};

/** Photos generated from their number; `EXTRA_PHOTOS` come on top of them. */
const GENERATED_COUNT = 90;

export const folders: Record<FolderKey, FixtureFolder> = {
  berlin: {
    dirName: "20250614 - Summer in Berlin",
    markdown: "berlin-event.md",
    collection: { kind: "album", type: "event", id: "summer-in-berlin-2025-06-14", title: "Summer in Berlin" },
  },
  evening: {
    dirName: "20251101 - Тихий вечер",
    markdown: "evening-event.md",
    collection: { kind: "album", type: "event", id: "tikhiy-vecher-2025-11-01", title: "Тихий вечер" },
  },
  cafe: {
    dirName: "20240510 - Café Müller",
    markdown: "cafe-place.md",
    collection: { kind: "album", type: "place", id: "cafe-mueller-2024-05-10", title: "Café Müller" },
  },
  lisbon: {
    dirName: "20250301 - Day in Lisbon",
    markdown: "lisbon-story.md",
    collection: { kind: "story", type: "story", id: "day-in-lisbon-2025-03-01", title: "Day in Lisbon" },
  },
  untitled: { dirName: "20240101 - Untitled Folder", markdown: null, collection: null },
};

/** Photo numbers (inclusive) per folder; the rest are loose photos in the content root. */
const FOLDER_RANGES: readonly [FolderKey, number, number][] = [
  ["berlin", 1, 12],
  ["evening", 13, 22],
  ["cafe", 23, 28],
  ["lisbon", 29, 40],
  ["untitled", 41, 45],
];

/** Sources at 4096 px, the ceiling for zoom: landscape except number 2. */
const LARGE: Record<number, [number, number]> = {
  1: [4096, 2731],
  2: [2731, 4096],
  13: [4096, 2731],
  90: [4096, 2731],
};
/** Smaller than the standard variant sizes. */
const SMALL: Record<number, [number, number]> = { 44: [320, 240], 45: [640, 480] };
/** One panorama. */
const PANORAMA: Record<number, [number, number]> = { 60: [3600, 900] };

const STANDARD_LONG_EDGE = 1280;

/** Months of the loose photos: `[year, month, how many]`, in photo order from number 46. */
const LOOSE_MONTHS: readonly [number, number, number][] = [
  [2024, 7, 4],
  [2024, 9, 4],
  [2024, 12, 4],
  [2025, 1, 3],
  [2025, 2, 3],
  [2025, 4, 4],
  [2025, 5, 4],
  [2025, 7, 4],
  [2025, 8, 4],
  [2025, 9, 4],
  [2025, 10, 4],
  [2025, 12, 3],
];

const CAMERAS: readonly [FixtureCamera, FixtureCamera] = [
  { make: "FixCam", model: "FX-1", lens: "FX 35mm f/1.8" },
  { make: "FixCam", model: "FX-2", lens: "FX 85mm f/1.4" },
];

const TAGS = ["street", "park", "portrait", "night", "architecture", "food"] as const;

const BERLIN = { lat: 52.52, lon: 13.405 };
const LISBON = { lat: 38.7223, lon: -9.1393 };
/** Every photo of the café album is taken at exactly this spot. */
export const CLUSTER_GPS = { lat: 52.5008, lon: 13.441 };

/** Small deterministic generator (mulberry32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const two = (value: number): string => String(value).padStart(2, "0");

function folderOf(n: number): FolderKey | null {
  return FOLDER_RANGES.find(([, from, to]) => n >= from && n <= to)?.[0] ?? null;
}

/** `[year, month, day]` of photo `n`. */
function dateOf(n: number, folder: FolderKey | null): [number, number, number] {
  switch (folder) {
    case "berlin":
      return [2025, 6, 14 + ((n - 1) % 3)];
    case "evening":
      return [2025, 11, 1];
    case "cafe":
      return [2024, 5, 10];
    case "lisbon":
      return [2025, 3, 1 + ((n - 29) % 2)];
    case "untitled":
      return [2024, 1, 1 + ((n - 41) % 3)];
    case null: {
      let index = n - 46;
      for (const [year, month, count] of LOOSE_MONTHS) {
        if (index < count) return [year, month, 3 + index * 6];
        index -= count;
      }
      throw new Error(`photo ${n} has no date`);
    }
  }
}

function titleOf(n: number, folder: FolderKey | null): string | undefined {
  const k = String(n).padStart(3, "0");
  switch (folder) {
    case "berlin":
      return n % 5 === 0 ? undefined : `Berlin street ${k}`;
    case "evening":
      return `Вечерняя набережная ${k}`;
    case "cafe":
      return `Café Müller, Fenster ${k}`;
    case "lisbon":
      return `Lisbon tram ${k}`;
    case "untitled":
      return undefined;
    case null:
      if (n % 11 === 0) return `Зелёный сквер ${k}`;
      if (n % 7 === 0) return `Grüner Park ${k}`;
      return n % 3 === 0 ? undefined : `Loose photo ${k}`;
  }
}

function placeOf(
  n: number,
  folder: FolderKey | null,
  random: () => number,
): Pick<FixturePhoto, "gps" | "city" | "country"> {
  const jitter = (base: { lat: number; lon: number }) => ({
    lat: Number((base.lat + (random() - 0.5) * 0.02).toFixed(5)),
    lon: Number((base.lon + (random() - 0.5) * 0.02).toFixed(5)),
  });
  switch (folder) {
    case "berlin":
      return { gps: jitter(BERLIN), city: "Berlin", country: "Germany" };
    case "cafe":
      return { gps: CLUSTER_GPS, city: "Berlin", country: "Germany" };
    case "evening":
    case "lisbon":
      return { gps: jitter(LISBON), city: "Lisbon", country: "Portugal" };
    case "untitled":
      return {};
    case null:
      // A few loose photos carry coordinates but no place name.
      return n >= 58 && n <= 62 ? { gps: jitter(BERLIN) } : {};
  }
}

function sizeOf(n: number): { width: number; height: number } {
  const special = LARGE[n] ?? SMALL[n] ?? PANORAMA[n];
  if (special) return { width: special[0], height: special[1] };
  const long = STANDARD_LONG_EDGE;
  const short = Math.round((long * 2) / 3);
  return n % 4 === 0 ? { width: short, height: long } : { width: long, height: short };
}

function buildPhotos(): FixturePhoto[] {
  const random = seeded(20250101);
  return Array.from({ length: GENERATED_COUNT }, (_, index): FixturePhoto => {
    const n = index + 1;
    const folder = folderOf(n);
    const [year, month, day] = dateOf(n, folder);
    const hour = 8 + Math.floor(random() * 12);
    const minute = Math.floor(random() * 60);
    const second = Math.floor(random() * 60);
    const tags: string[] = [TAGS[n % TAGS.length] ?? "street", TAGS[(n + 2) % TAGS.length] ?? "park"];
    if (folder === "berlin" || folder === "cafe") tags.push("berlin");
    if (folder === "evening" || folder === "lisbon") tags.push("lisbon");
    const title = titleOf(n, folder);
    const camera = CAMERAS[n % 2] ?? CAMERAS[0];
    return {
      n,
      id: `fx-${String(n).padStart(3, "0")}`,
      file: `fx-${String(n).padStart(3, "0")}.jpg`,
      folder,
      takenAt: `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}:${two(second)}`,
      ...sizeOf(n),
      ...(title === undefined ? {} : { title }),
      ...(n % 3 === 1 ? { description: `Description of photo ${n}.` } : {}),
      tags: [...new Set(tags)],
      ...placeOf(n, folder, random),
      camera,
    };
  });
}

/**
 * Photos that exist for one specific behaviour each, written out by hand (numbers from 91).
 * - `BIG_CLUSTER`: see below.
 * - `YEAR_MISMATCH`: a production-style id whose date is a year the EXIF capture time disagrees
 *   with, so the timeline deep link cannot rely on the file name.
 */
const EXTRA_PHOTOS: readonly FixturePhoto[] = [
  {
    n: 91,
    id: "20250105-dsc00091",
    file: "20250105-DSC00091.jpg",
    folder: null,
    takenAt: "2024-03-03T10:20:30",
    width: 1280,
    height: 853,
    title: "Mismatched year",
    tags: ["street"],
    camera: must(CAMERAS[0], "camera"),
  },
];

/** More photos at one spot than a map popup lists at once (`POPUP_LIMIT`, 12). */
export const BIG_CLUSTER_GPS = { lat: 48.8584, lon: 2.2945 };
const BIG_CLUSTER_SIZE = 14;
const BIG_CLUSTER: readonly FixturePhoto[] = Array.from({ length: BIG_CLUSTER_SIZE }, (_, index) => {
  const n = 92 + index;
  const k = String(n).padStart(3, "0");
  return {
    n,
    id: `fx-${k}`,
    file: `fx-${k}.jpg`,
    folder: null,
    takenAt: `2023-09-10T${two(9 + index)}:15:00`,
    width: 1280,
    height: 853,
    title: `Plaza ${k}`,
    tags: ["landmark"],
    gps: BIG_CLUSTER_GPS,
    camera: must(CAMERAS[0], "camera"),
  };
});

/**
 * Three photos for ordering: two share their capture time to the second (the id decides), one
 * is 30 seconds later but still the same minute as the others (the tuple only carries minutes).
 */
const TIED_AT = "2022-02-02T12:00:00";
const TIED: readonly FixturePhoto[] = [
  { n: 106, takenAt: TIED_AT },
  { n: 107, takenAt: TIED_AT },
  { n: 108, takenAt: "2022-02-02T12:00:30" },
].map(({ n, takenAt }) => ({
  n,
  id: `fx-${n}`,
  file: `fx-${n}.jpg`,
  folder: null,
  takenAt,
  width: 1280,
  height: 853,
  title: `Tied moment ${n}`,
  tags: ["tie"],
  camera: must(CAMERAS[1], "camera"),
}));

export const photos: readonly FixturePhoto[] = [
  ...buildPhotos(),
  ...EXTRA_PHOTOS,
  ...BIG_CLUSTER,
  ...TIED,
];

/** The photos of the big cluster, oldest first. */
export const bigClusterPhotos = (): FixturePhoto[] => [...BIG_CLUSTER];

export const PHOTO_COUNT = photos.length;

/** The photo whose file name says 2025 and whose capture time says 2024. */
export const YEAR_MISMATCH: FixturePhoto = must(EXTRA_PHOTOS[0], "year mismatch photo");

const byId = new Map(photos.map((photo) => [photo.id, photo]));

export function photoById(id: string): FixturePhoto {
  const photo = byId.get(id);
  if (!photo) throw new Error(`Unknown fixture photo ${id}`);
  return photo;
}

/** Photos in a folder, oldest first (the order of an album page). */
export function photosIn(folder: FolderKey): FixturePhoto[] {
  return photos
    .filter((photo) => photo.folder === folder)
    .sort((a, b) => a.takenAt.localeCompare(b.takenAt) || a.id.localeCompare(b.id));
}

/** Every photo, newest first: the order of the timeline. */
export function timelineOrder(): FixturePhoto[] {
  return [...photos].sort((a, b) => b.takenAt.localeCompare(a.takenAt) || a.id.localeCompare(b.id));
}

type Collection = NonNullable<FixtureFolder["collection"]> & { folder: FolderKey; photoCount: number };

function collectionsOf(kind: "album" | "story"): Collection[] {
  return (Object.entries(folders) as [FolderKey, FixtureFolder][]).flatMap(([folder, entry]) =>
    entry.collection?.kind === kind
      ? [{ ...entry.collection, folder, photoCount: photosIn(folder).length }]
      : [],
  );
}

/** The albums the pipeline publishes, newest first (the order of the albums page). */
export const albums: readonly Collection[] = collectionsOf("album").sort((a, b) =>
  b.id.slice(-10).localeCompare(a.id.slice(-10)),
);

/** The stories the pipeline publishes. */
export const stories: readonly Collection[] = collectionsOf("story");

function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`The fixture description has no ${what}`);
  return value;
}

/** The albums the specs single out: Cyrillic title, umlaut title and `place` type, a plain event. */
export const cyrillicAlbum = must(albums.find((album) => album.folder === "evening"), "Cyrillic album");
export const placeAlbum = must(albums.find((album) => album.type === "place"), "place album");
export const eventAlbum = must(albums.find((album) => album.folder === "berlin"), "event album");
export const story = must(stories[0], "story");

/** Photos of the café album share one coordinate pair; the cluster the map must keep apart. */
export const clusterPhotos = (): FixturePhoto[] => photosIn("cafe");

/** What free-text search looks at, as the site normalises it (lowercase here is enough). */
function searchText(photo: FixturePhoto): string {
  const collection = photo.folder === null ? undefined : folders[photo.folder].collection;
  return [photo.title, photo.description, ...photo.tags, collection?.title, photo.city, photo.country, photo.id]
    .filter((part): part is string => part !== undefined)
    .join(" ")
    .toLowerCase();
}

/** The photos a one-word search finds. */
export function searchMatches(word: string): FixturePhoto[] {
  return photos.filter((photo) => searchText(photo).includes(word.toLowerCase()));
}

/** The query most search specs use, and how many photos it finds. */
export const BERLIN_QUERY = "berlin";
export const BERLIN_MATCHES = searchMatches(BERLIN_QUERY).length;

/** Photos in the HTML of the timeline page; the rest is fetched by year (`src/pages/index.astro`). */
export const TIMELINE_INITIAL = 60;

/** First landscape and first portrait photo, newest first. */
export const landscapeId = timelineOrder().find((photo) => photo.width > photo.height)?.id ?? "";
export const portraitId = timelineOrder().find((photo) => photo.height > photo.width)?.id ?? "";

/** The newest photo: the first of the timeline, and a 4096 px source, so zoom has a variant. */
export const newestPhoto: FixturePhoto = must(timelineOrder()[0], "photos");

/** Photos with GPS. */
export const geoPhotos = (): FixturePhoto[] => photos.filter((photo) => photo.gps !== undefined);

/** Years present, ascending. */
export const years = [...new Set(photos.map((photo) => photo.takenAt.slice(0, 4)))].sort();
