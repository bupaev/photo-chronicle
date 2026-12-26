/**
 * The leak scanner behind `pnpm check:leaks` (docs/access-control.md). After a build it looks in
 * everything the site would publish for what must not be there: the id and the hash of every
 * non-public photo, every person's name and id (also in NFC and NFD form, in another case,
 * transliterated, as a slug, percent-encoded and JSON- or HTML-escaped), the `media-private/`
 * paths, the keys `faces` and `visibilityReasons`, every unlisted slug outside its own
 * `/u/<slug>/` pages; and, in the public media folder, any file that does not belong to a public
 * or an unlisted photo. An unlisted photo's id and hash may appear inside its own section.
 *
 * A share link's id (`pnpm share`, `shares.json`) must appear nowhere in the public site, in a file or in
 * a file name, and nothing of a share's build (`dist-shares/`) may be in it: not a page of one, not its
 * folder, not its `media.json`.
 *
 * It also checks that the public build is only the public site: no PHP and no code or markup of the
 * login gate (the full build's sign-out form, `pc_session`, the users file, the gate's folders), and
 * none of the secrets of this installation (the unlisted-links key, the session secret).
 *
 * It does not trust the audience filter, it checks its output: a bug in the filter, a new page that
 * reads the index in some other way, or a person's name typed into a photo caption all show up here.
 * Pure over the data it is given (`scanText`, `findMediaLeaks`); `check-leaks.ts` reads the files.
 */
import { transliterate } from "../src/lib/slug.ts";
import { artifactsOf, isDownloadPath } from "../src/lib/media-spec.ts";
import type { ChronicleIndex } from "../src/lib/schema.ts";

type LeakKind =
  | "photo-id"
  | "photo-hash"
  | "person-name"
  | "person-id"
  | "private-media-path"
  | "access-key"
  | "unlisted-slug"
  | "media-file"
  | "private-root"
  | "gate-code"
  | "secret"
  | "symlink"
  | "file-type"
  | "unexpected-file"
  | "media-metadata"
  | "share-id"
  | "share-build";

export type Leak = {
  kind: LeakKind;
  /** The file, relative to the folder that was scanned. */
  file: string;
  /** What was found; masked by `describe` unless the report is verbose. */
  needle: string;
};

type Needles = {
  /** Lowercase id of each non-public photo, and the unlisted section it may appear in (none for a private one). */
  photoIds: ReadonlyMap<string, string | undefined>;
  /**
   * The same for the hash8 of the media files. The same bytes can belong to several photos (a copy that is
   * unlisted in one section and private elsewhere), so a hash has every section it may appear in.
   */
  hashes: ReadonlyMap<string, ReadonlySet<string | undefined>>;
  /** Lowercase names in every form worth matching, with the person they belong to. */
  names: ReadonlyMap<string, string>;
  personIds: ReadonlySet<string>;
  /** Unlisted slugs. */
  slugs: ReadonlySet<string>;
  /**
   * The configured author attribution strings (`publicAuthorAttributions` in `src/i18n/en.ts`) that
   * contain a name, lowercase. The owner's name in "a chronicle by …" is published on purpose, so
   * exactly these strings are not searched for names. The same name anywhere else still is.
   */
  siteText: readonly string[];
};

/**
 * The unlisted section a file or media path is in (`u/<slug>/…`), if any. The section's "Download all"
 * list (`data/downloads/u/<slug>.json`) is part of it: it names the section's own files and nothing else.
 */
function sectionOf(file: string): string | undefined {
  return /^u\/([A-Za-z0-9_-]{22})\//.exec(file)?.[1] ?? /^data\/downloads\/u\/([A-Za-z0-9_-]{22})\.json$/.exec(file)?.[1];
}

const TOKEN = /[\p{L}\p{N}_-]+/gu;
const NAME_CHAR = /[\p{L}\p{N}]/u;
const PRIVATE_MEDIA_PATH = /media-private|(?<![\p{L}\p{N}_-])private\/\d{4}\//u;
const ACCESS_KEY = /visibilityReasons|(?<![\p{L}\p{N}_$])faces["']?\s*:/u;

/** Every form of a name worth looking for, lowercase; escapes are undone in `decoded`. */
function nameForms(name: string): string[] {
  const nfc = name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const latin = transliterate(nfc);
  const forms = new Set([nfc, latin, latin.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")]);
  return [...forms].filter((form) => form.length >= 3);
}

/** The text with JSON `\uXXXX`, percent-encoded and HTML numeric escapes turned into characters. */
function decoded(text: string): string {
  return text
    .replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&nbsp;/gi, " ");
}

/** The `hash8` of a media file name: poster variants, JPEG, video rendition (`.mp4`) and sprite. */
const hashOf = (path: string) => /\.([0-9a-f]{8})\.(?:avif|jpg|mp4)$/.exec(path)?.[1];

/** What to look for, from the index (every photo, person and unlisted collection) and the registry's names. */
export function buildNeedles(
  index: ChronicleIndex,
  registryNames: readonly string[] = [],
  siteCopy: readonly string[] = [],
): Needles {
  // Every file of a record (`artifactsOf`), whatever its kind: the hash of a video's rendition is a hash too.
  const variantsOf = (photo: ChronicleIndex["photos"][number]) => artifactsOf(photo);
  const publicHashes = new Set<string>();
  for (const photo of index.photos) {
    if (photo.visibility !== "public") continue;
    for (const variant of variantsOf(photo)) {
      const hash = hashOf(variant.path);
      if (hash) publicHashes.add(hash);
    }
  }
  const hidden = index.photos.filter((photo) => photo.visibility !== "public");
  const sectionOfPhoto = (photo: ChronicleIndex["photos"][number]) =>
    photo.visibility === "unlisted" ? sectionOf(artifactsOf(photo).find((artifact) => artifact.role === "jpeg")?.path ?? "") : undefined;
  const hashes = new Map<string, Set<string | undefined>>();
  for (const photo of hidden) {
    for (const variant of variantsOf(photo)) {
      const hash = hashOf(variant.path);
      // A photo with the same bytes as a public one shares its hash: that is not a leak.
      if (hash && !publicHashes.has(hash)) hashes.set(hash, (hashes.get(hash) ?? new Set()).add(sectionOfPhoto(photo)));
    }
  }
  const names = new Map<string, string>();
  const personIds = new Set<string>();
  for (const person of index.people) {
    personIds.add(person.id.toLowerCase());
    for (const form of nameForms(person.name)) names.set(form, person.id);
  }
  for (const name of registryNames) {
    for (const form of nameForms(name)) if (!names.has(form)) names.set(form, name);
  }
  const slugs = new Set(
    [...index.albums, ...index.stories].flatMap((entry) =>
      entry.unlistedSlug === undefined ? [] : [entry.unlistedSlug],
    ),
  );
  const siteText = siteCopy
    .map((text) => text.normalize("NFC").toLowerCase())
    .filter((text) => [...names.keys()].some((form) => containsName(text, form)));
  return {
    siteText,
    photoIds: new Map(hidden.map((photo) => [photo.id.toLowerCase(), sectionOfPhoto(photo)])),
    hashes,
    names,
    personIds,
    slugs,
  };
}

/** Whether `form` occurs in `haystack` as a whole word (not inside a longer run of letters or digits). */
function containsName(haystack: string, form: string): boolean {
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(form, from);
    if (at === -1) return false;
    const before = haystack[at - 1];
    const after = haystack[at + form.length];
    if (
      (before === undefined || !NAME_CHAR.test(before)) &&
      (after === undefined || !NAME_CHAR.test(after))
    ) {
      return true;
    }
    from = at + 1;
  }
}

/**
 * What belongs to the login gate or to the full build, not to the public site: PHP, the password and
 * session functions, the full build's sign-out form (the marker of a page of `dist-full/`), the
 * session cookie, the users file and the private folders. The public login page names `/login`
 * only, which is not matched.
 */
const GATE_CODE =
  /<\?php|password_verify|password_hash|sodium_crypto|hash_hmac|\$argon2id\$|session_secret|pc_session|pc_share|users\.json|shares\.json|chronicle-private|dist-full|dist-shares|action=["']?\/logout/;

/** A file that has no place in the public site whatever it contains: PHP, `.htaccess`, the users file. */
export function isGateFile(file: string): boolean {
  const name = file.split("/").at(-1) ?? file;
  return (
    /\.(?:php\d*|phtml|phar|inc)$/i.test(name) ||
    name.startsWith(".ht") ||
    name === "users.json" ||
    name === "shares.json" ||
    name === "media.json"
  );
}

/** A folder of the share builds' root (`dist-shares`) inside the public site: the whole build was copied there. */
/** The marker every page of a share build carries (`base-layout.astro`); no page of the public build has it. */
export const SHARE_BUILD_MARKER = '<meta name="chronicle-build" content="share">';

export function isShareBuildPath(file: string): boolean {
  return file.split("/").some((part) => part === "dist-shares" || part === ".dist-e2e-shares");
}

/**
 * The ids of the shares in the text of a `shares.json`. A file that is not valid still gives its ids
 * (every `"id": "..."`), because this runs against files that someone may have edited by hand.
 */
export function shareIdsIn(text: string): string[] {
  try {
    const data: unknown = JSON.parse(text);
    const shares = typeof data === "object" && data !== null && "shares" in data && Array.isArray(data.shares) ? data.shares : [];
    return shares.flatMap((share: unknown) =>
      typeof share === "object" && share !== null && "id" in share && typeof share.id === "string" ? [share.id] : [],
    );
  } catch {
    return [...text.matchAll(/"id"\s*:\s*"([^"]+)"/g)].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
  }
}

/** A share id in a published file's text, or, when `text` is undefined, in its name (an id is a capability: it must never be published). */
export function scanShareIds(file: string, text: string | undefined, ids: readonly string[]): Leak[] {
  const subject = text === undefined ? file : text;
  // As written, and with the escapes undone (`\u0041`, `%41`, `&#65;`): an id spelled in a way a browser reads back must not slip by.
  const forms = [subject, decoded(subject)];
  return ids.flatMap((id) =>
    id.length >= 16 && forms.some((form) => form.includes(id)) ? [{ kind: "share-id" as const, file, needle: id }] : [],
  );
}

/** The text with every known share id replaced, so that a report (a file name included) never repeats one. */
export function redactShareIds(text: string, ids: readonly string[]): string {
  return ids.reduce((result, id) => (id.length >= 16 ? result.split(id).join("<share id>") : result), text);
}

/** Leaks of the gate and of secrets in the text of one published file. */
export function scanGate(file: string, text: string, secrets: readonly string[]): Leak[] {
  const leaks: Leak[] = [];
  const code = GATE_CODE.exec(text);
  if (code) leaks.push({ kind: "gate-code", file, needle: code[0] });
  // Secrets are matched as they are: a key that someone encoded first is beyond what a scan can know.
  for (const secret of secrets) {
    if (secret.length >= 16 && text.includes(secret)) leaks.push({ kind: "secret", file, needle: "a secret of .env" });
  }
  return leaks;
}

/** Leaks in the text of one published file; `file` is relative to the dist folder. */
export function scanText(file: string, text: string, needles: Needles): Leak[] {
  const leaks: Leak[] = [];
  const add = (kind: LeakKind, needle: string) => {
    if (!leaks.some((leak) => leak.kind === kind && leak.needle === needle)) {
      leaks.push({ kind, file, needle });
    }
  };

  const normalized = text.normalize("NFC");
  const own = sectionOf(file);
  // An unlisted photo may be named inside its own section, and nowhere else.
  const allowedHere = (section: string | undefined) => section !== undefined && section === own;
  for (const view of [normalized.toLowerCase(), decoded(normalized).toLowerCase()]) {
    for (const token of view.match(TOKEN) ?? []) {
      if (needles.photoIds.has(token) && !allowedHere(needles.photoIds.get(token))) {
        add("photo-id", token);
      }
      const sections = needles.hashes.get(token);
      if (sections !== undefined && ![...sections].some(allowedHere)) add("photo-hash", token);
      if (needles.personIds.has(token)) add("person-id", token);
    }
    const withoutCopy = needles.siteText.reduce((rest, copy) => rest.split(copy).join(" "), view);
    for (const [form, owner] of needles.names) {
      if (containsName(withoutCopy, form)) add("person-name", owner);
    }
  }
  // Slugs are case-sensitive (base64url), so they are matched on the original text.
  for (const token of normalized.match(TOKEN) ?? []) {
    if (needles.slugs.has(token) && token !== own) add("unlisted-slug", token);
  }
  const privatePath = PRIVATE_MEDIA_PATH.exec(text);
  if (privatePath) add("private-media-path", privatePath[0]);
  const key = ACCESS_KEY.exec(text);
  if (key) add("access-key", key[0]);
  return leaks;
}

/**
 * The needles for a SHARE build: the photos the share shows (the shared item's own, private ones included)
 * may be named, their hashes may appear; everything else that is not public is still a leak.
 */
export function shareNeedles(needles: Needles, shown: ChronicleIndex["photos"]): Needles {
  const ids = new Set(shown.map((photo) => photo.id.toLowerCase()));
  const hashes = new Set(shown.flatMap((photo) => artifactsOf(photo).flatMap((artifact) => hashOf(artifact.path) ?? [])));
  return {
    ...needles,
    photoIds: new Map([...needles.photoIds].filter(([id]) => !ids.has(id))),
    hashes: new Map([...needles.hashes].filter(([hash]) => !hashes.has(hash))),
  };
}

/** Leaks in a file of a share build: the usual scan, except that a shared private photo's media path is its own business. */
export function scanShareText(file: string, text: string, needles: Needles, otherShareIds: readonly string[]): Leak[] {
  const found = scanText(file, text, needles).filter((leak) => leak.kind !== "private-media-path");
  // The folder of the private media is never named; the paths of the shared photos (`/media/private/<year>/...`) are.
  if (text.includes("media-private")) found.push({ kind: "private-media-path", file, needle: "media-private" });
  return [...found, ...scanShareIds(file, text, otherShareIds)];
}

/**
 * Files of a published media folder (relative paths) that no public or unlisted photo owns: a
 * private photo's file, or anything else that should not be uploaded.
 */
export function findMediaLeaks(
  files: readonly string[],
  index: ChronicleIndex,
  where: string,
): Leak[] {
  const allowed = new Set(
    index.photos
      .filter((photo) => photo.visibility !== "private")
      .flatMap((photo) => artifactsOf(photo).map((artifact) => artifact.path)),
  );
  return files
    .filter((file) => !file.split("/").some((part) => part.startsWith(".")))
    .filter((file) => !allowed.has(file))
    .map((file): Leak => ({ kind: "media-file", file: `${where}/${file}`, needle: file }));
}

/** One line per leak; names, ids and slugs are masked unless `verbose`, so that a log never repeats them. */
export function describe(leak: Leak, verbose: boolean): string {
  const personal = ["person-name", "person-id", "photo-id", "unlisted-slug", "share-id"].includes(leak.kind);
  const shown =
    verbose || !personal ? leak.needle : `${leak.needle.slice(0, 2)}… (${leak.needle.length} characters)`;
  return `${leak.file}: ${leak.kind}: ${shown}`;
}

/**
 * The ExifTool groups (`-G1`) that hold EXIF, XMP, IPTC, GPS and maker data. A published media file
 * must carry none of them: the encoder strips everything, and this proves that it did (a camera's
 * serial number, a location or a person's name in a thumbnail's metadata).
 */
const METADATA_GROUP =
  /^(?:IFD\d*|ExifIFD|GPS|InteropIFD|SubIFD\d*|ThumbnailIFD|XMP(?:-.+)?|IPTC|Photoshop|MakerNotes|MPF\d*|Adobe|Canon|Nikon|Sony|Olympus|Panasonic|Pentax|Fuji(?:Film)?|Samsung|Apple|Leica|Ricoh|Sigma|Minolta|Casio|Kodak|Google|DJI)$/;

/** The metadata tags (`Group:Tag`) in an ExifTool `-G1` record. */
function metadataTags(record: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(record).filter((key) => {
    const colon = key.indexOf(":");
    return colon > 0 && METADATA_GROUP.test(key.slice(0, colon));
  });
}

/**
 * The metadata tags (`Group:Tag`) a public photo download (`.full.<hash8>.jpg`) may carry: the capture time,
 * the offset, the credit the owner's export put in the source, and the structural tags of the EXIF block
 * (`pipeline/exif-segment.ts` writes exactly these). Nothing else: no GPS, camera, lens, serial number,
 * keywords, title, caption, XMP, IPTC, thumbnail or maker notes.
 */
const DOWNLOAD_ALLOWED_TAGS: ReadonlySet<string> = new Set([
  "IFD0:Artist",
  "IFD0:Copyright",
  "ExifIFD:DateTimeOriginal",
  "ExifIFD:OffsetTimeOriginal",
  "IFD0:YCbCrPositioning",
  "ExifIFD:ExifVersion",
  "ExifIFD:ComponentsConfiguration",
  "ExifIFD:ColorSpace",
  "ExifIFD:ExifImageWidth",
  "ExifIFD:ExifImageHeight",
]);

/** The metadata tags of a public download that are not on its allowlist (`DOWNLOAD_ALLOWED_TAGS`), from an ExifTool `-G1 -a` record. */
export function downloadMetadataProblems(record: Readonly<Record<string, unknown>>): string[] {
  return metadataTags(record).filter((tag) => !DOWNLOAD_ALLOWED_TAGS.has(tag));
}

/** The metadata problems of a public media file by its name: a download may carry its date and credit, an MP4 follows its own rules, any other file none. */
export function mediaMetadataProblems(file: string, record: Readonly<Record<string, unknown>>): string[] {
  if (file.endsWith(".mp4")) return videoMetadataProblems(record);
  return isDownloadPath(file) ? downloadMetadataProblems(record) : metadataTags(record);
}

/** Groups (`-G1`) that carry ExifTool's own bookkeeping or the file system, not the file's metadata. */
const BOOKKEEPING_GROUP = /^(?:ExifTool|System|File|Composite)$/;
/** Metadata containers of an MP4: nothing may be in them except the encoder's name. */
const FREE_FORM_GROUP = /^(?:Keys|UserData|ItemList|Meta|UserData\d*|Doc\d+)$/;
/** Handler names a plain encoder writes; anything else is a custom name (a camera, a person, an app). */
const GENERIC_HANDLER = /^(?:VideoHandler|SoundHandler|DataHandler|SubtitleHandler|Core Media (?:Video|Audio|Data)|Apple (?:Video|Sound|Alias Data) Media Handler|ISO Media file produced by .+)?$/;
/** A date or time that is only zeros: a stripped timestamp. */
const ZERO_DATE = /^[0:.\s+-]*(?:s|UTC)?$/;

/**
 * Why a public MP4 may not be published, from its ExifTool `-G1 -a -ee` record: a location of any
 * kind (the `GPS` composites, `©xyz`, an ISO 6709 string, a `LocationInformation` item), any date that
 * is not zero, XMP, any other metadata group (EXIF, IPTC, maker notes), any free-form item
 * (`Keys`, `UserData`, `ItemList`) other than the encoder's name, and a handler with a custom name.
 * Structural fields (generic handlers, colour information, zero timestamps) are fine.
 */
export function videoMetadataProblems(record: Readonly<Record<string, unknown>>): string[] {
  const problems = new Set<string>();
  const text = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value) ?? "");
  for (const [key, value] of Object.entries(record)) {
    const colon = key.indexOf(":");
    if (colon <= 0) continue;
    const group = key.slice(0, colon);
    const tag = key.slice(colon + 1);
    const shown = text(value);
    if (/GPS|Location|xyz|Latitude|Longitude/i.test(tag) || /^[+-]\d{2,}(?:\.\d+)?[+-]\d{3,}/.test(shown)) problems.add(`location (${key})`);
    if (BOOKKEEPING_GROUP.test(group) && group !== "Composite") continue;
    if (/^XMP/.test(group)) problems.add(`XMP (${key})`);
    else if (metadataTags({ [key]: value }).length > 0) problems.add(`metadata (${key})`);
    if (/Date|DateTime/.test(tag) && !ZERO_DATE.test(shown) && group !== "Composite") problems.add(`date (${key})`);
    if (FREE_FORM_GROUP.test(group) && tag !== "Encoder" && !/Date/.test(tag)) problems.add(`item (${key})`);
    if (tag === "HandlerDescription" && !GENERIC_HANDLER.test(shown)) problems.add(`custom handler name (${key})`);
  }
  return [...problems].sort();
}

/** The extensions a public build contains; anything else is not part of this site. */
const DIST_EXTENSIONS = /\.(?:html?|json|xml|js|mjs|css|txt|svg|woff2?|avif|jpe?g|mp4|webp|png|ico|webmanifest|map)$/i;

/** Whether a file of dist has an extension the site produces. */
export function isExpectedDistFile(file: string): boolean {
  return DIST_EXTENSIONS.test(file);
}

/** Whether a path inside dist is a file the scanner reads as text. */
export function isTextFile(file: string): boolean {
  return /\.(?:html?|json|xml|js|mjs|cjs|css|txt|svg|map|webmanifest)$/i.test(file);
}
