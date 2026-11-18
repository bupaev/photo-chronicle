/**
 * The steps of `pnpm deploy`, as data: a pure function of the settings, what is on disk and the
 * publish plan (docs/publishing.md: "The upload order", "Deleting: privacy first", "A share is
 * deployed as a whole folder"). `lftp.ts` turns a step into an lftp script and runs it; nothing
 * here touches the network or the disk.
 *
 * Every operation names its LOCAL source by kind, not by path, and `checkSteps` holds the rules about
 * which source may go where, which is what keeps private material out of the docroot:
 *
 *   dist/, .chronicle/media        only into the docroot
 *   dist-full/                     only into <private>/site
 *   .chronicle/media-private/      only into <private>/media-private
 *   dist-shares/<id>/              only into <private>/shares/<id>.new (then swapped in)
 *   gate/lib/, config.php, users.json, shares.json   only into the private folder
 *   gate.php, .htaccess            only into the docroot
 *
 * There is no source kind for the content root or for any other part of `.chronicle/`. `buildSteps`
 * runs the check itself, so a step list that breaks a rule never leaves this module.
 */
import { SHARE_ID_PATTERN } from "../../src/lib/shares.ts";
import type { DeployConfig } from "./config.ts";
import { MEDIA_REL } from "./media.ts";

export type PrivateFile = "config.php" | "users.json" | "shares.json" | "gate.php";

export type LocalSource =
  | { kind: "chronicle-media" }
  | { kind: "chronicle-media-private" }
  | { kind: "dist-dir"; name: string }
  | { kind: "dist-file"; name: string }
  | { kind: "dist-full" }
  | { kind: "dist-share"; id: string }
  | { kind: "gate-lib" }
  | { kind: "private-file"; name: PrivateFile }
  | { kind: "gate-file"; name: "htaccess" | "htaccess-immutable" };

export type Op =
  | { op: "mkdir"; remote: string }
  | { op: "mirror"; local: LocalSource; remote: string; delete: boolean; ignoreTime: boolean }
  | { op: "put"; local: LocalSource; remote: string }
  | { op: "rm"; remote: string; recursive: boolean }
  /** `soft`: a failed move is reported and the script goes on (the caller has a fallback). */
  | { op: "mv"; source: string; target: string; soft?: true }
  | { op: "chmod"; mode: "600" | "644" | "700"; remote: string }
  /** Removes the `.in.*` temporary names an interrupted upload left in the year folders of `remote` (`media` or `media-private`), and nothing else. */
  | { op: "rm-temp"; remote: string }
  /** Removes the folders of <private>/shares/ that are not live shares; resolved against a remote listing (`pruneShareOps`). */
  | { op: "prune-shares"; keep: string[] };

export type Step = {
  id: string;
  title: string;
  ops: Op[];
  /** A failure is reported but does not stop the run (a folder that may not exist yet). */
  tolerateFailure?: boolean;
};

export type DeployInput = {
  config: DeployConfig;
  /** The entries of the top level of `dist/`. */
  dist: { dirs: readonly string[]; files: readonly string[] };
  /** `.chronicle/media/` exists. */
  media: boolean;
  /** `.chronicle/media-private/` exists. */
  mediaPrivate: boolean;
  /** The ids of the live (not expired) shares; each has a build in `dist-shares/`. */
  shareIds: readonly string[];
  /** Which of config.php, users.json, shares.json and gate.php exist in `.chronicle-private/`. */
  privateFiles: readonly PrivateFile[];
  /** The plan's "delete now": docroot-relative paths. */
  deleteNow: readonly string[];
  /** Superseded files past their retention period: docroot-relative, or `media-private/<rel>` in the private folder. */
  deleteLater: readonly string[];
  /** Media files that changed side, as `<year>/<file>` (`planMedia`). */
  moves: { toPrivate: readonly string[]; toPublic: readonly string[] };
  /** Top-level folders of the last deploy that this build no longer has: removed from the docroot with the pages. */
  removedRoutes: readonly string[];
};

/** Names that must never be at the top of the public build: they mean something private leaked into `dist/`. */
const FORBIDDEN_IN_DIST = new Set([
  "dist-full", "dist-shares", "media-private", "chronicle-private", "state", "site", "shares", "gate",
  "users.json", "shares.json", "config.php",
]);
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
/** Whatever the host does with it, a path in an lftp script is quoted; these characters cannot be quoted safely. */
const UNQUOTABLE = /[\0\r\n"\\]/;
const DETAIL_PAGES = ["photo", "album", "story", "u"];

/** Detail pages first, then data, then the index pages, then the files of the top level (the sitemap last). */
function dirRank(name: string): number {
  const detail = DETAIL_PAGES.indexOf(name);
  if (detail !== -1) return detail;
  return name === "data" ? DETAIL_PAGES.length : DETAIL_PAGES.length + 1;
}

function sorted(names: readonly string[], rank: (name: string) => number): string[] {
  return [...names].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
}

export function buildSteps(input: DeployInput): Step[] {
  const { config, deleteNow, deleteLater } = input;
  const docroot = config.docroot;
  const priv = config.privateDir;
  const has = (name: PrivateFile) => input.privateFiles.includes(name);
  if (!has("gate.php") || !has("config.php")) {
    throw new Error('.chronicle-private/ has no config.php and gate.php: run "pnpm gate:config" first.');
  }
  for (const id of input.shareIds) {
    if (!SHARE_ID_PATTERN.test(id)) throw new Error("A share id is malformed.");
  }

  const dirs: string[] = [];
  const files: string[] = [];
  for (const [kind, names] of [["dir", input.dist.dirs], ["file", input.dist.files]] as const) {
    for (const name of names) {
      if (name.startsWith(".") || name === "media" || name === "_astro" || name === "gate.php") continue;
      if (FORBIDDEN_IN_DIST.has(name) || name.endsWith(".php")) {
        throw new Error(`dist/ has "${name}" at its top level: that is private or server code and never goes into the docroot. Rebuild and run "pnpm check:leaks".`);
      }
      if (!PLAIN_NAME.test(name)) throw new Error(`dist/ has an entry with an unusual name (${JSON.stringify(name)}); refusing to upload it.`);
      (kind === "dir" ? dirs : files).push(name);
    }
  }

  const steps: Step[] = [];
  const mkdir = (remote: string): Op => ({ op: "mkdir", remote });
  const put = (local: LocalSource, remote: string): Op => ({ op: "put", local, remote });

  // 1. Privacy deletions: before anything else. A public file that became private is MOVED to the private
  // media; the removal of its public path follows in the same script, so a move that failed (the file is not
  // on the server) still leaves no public copy, and the normal upload of the private side brings the file.
  const yearDirs = (folder: string, rels: readonly string[]) => [...new Set(rels.map((rel) => `${folder}/${rel.split("/")[0]}`))].sort();
  const publicRemovals = [...new Set([...deleteNow, ...input.moves.toPrivate.map((rel) => `media/${rel}`)])];
  if (publicRemovals.length > 0) {
    steps.push({
      id: "delete-now",
      title: `Privacy deletions (${input.moves.toPrivate.length} moved to the private media, ${publicRemovals.length} public path(s) removed)`,
      ops: [
        ...yearDirs(`${priv}/media-private`, input.moves.toPrivate).map(mkdir),
        ...input.moves.toPrivate.map((rel): Op => ({ op: "mv", source: `${docroot}/media/${rel}`, target: `${priv}/media-private/${rel}`, soft: true })),
        ...publicRemovals.map((path): Op => ({ op: "rm", remote: `${docroot}/${path}`, recursive: false })),
      ],
    });
  }
  // Folders of shares that were revoked or expired: they hold private pages, so they go with the privacy deletions.
  if (has("shares.json")) {
    steps.push({
      id: "prune-shares",
      title: "Remove the folders of revoked and expired shares",
      ops: [{ op: "prune-shares", keep: [...input.shareIds] }],
      tolerateFailure: true,
    });
  }

  // 2. The private folder.
  // Created and closed (700) before anything is put into it.
  steps.push({
    id: "private-root",
    title: "Create the private folder",
    ops: [mkdir(priv), { op: "chmod", mode: "700", remote: priv }, mkdir(`${priv}/shares`)],
  });
  if (input.moves.toPublic.length > 0) {
    // Private to public: a rename into the public media. A failed move falls back to the normal upload below;
    // the private copy is removed either way (it is public now, so nothing is lost by it).
    steps.push({
      id: "media-moves",
      title: `Media that became public (${input.moves.toPublic.length} moved)`,
      ops: [
        ...yearDirs(`${docroot}/media`, input.moves.toPublic).map(mkdir),
        ...input.moves.toPublic.map((rel): Op => ({ op: "mv", source: `${priv}/media-private/${rel}`, target: `${docroot}/media/${rel}`, soft: true })),
        ...input.moves.toPublic.map((rel): Op => ({ op: "rm", remote: `${priv}/media-private/${rel}`, recursive: false })),
      ],
    });
  }
  // 3. The public media and assets (add only, nothing refers to them yet) go up BEFORE the full site and the shares,
  // which name the new media, then the private side, then the pages.
  const immutable = (folder: string): Op[] => [
    mkdir(`${docroot}/${folder}`),
    put({ kind: "gate-file", name: "htaccess-immutable" }, `${docroot}/${folder}/.htaccess`),
  ];
  if (input.media) {
    steps.push({
      id: "public-media",
      title: "Public media (add only)",
      ops: [
        ...immutable("media"),
        { op: "rm-temp", remote: `${docroot}/media` },
        { op: "mirror", local: { kind: "chronicle-media" }, remote: `${docroot}/media`, delete: false, ignoreTime: true },
      ],
    });
  }
  if (input.dist.dirs.includes("_astro")) {
    steps.push({
      id: "public-assets",
      title: "Build assets (add only)",
      ops: [
        ...immutable("_astro"),
        { op: "mirror", local: { kind: "dist-dir", name: "_astro" }, remote: `${docroot}/_astro`, delete: false, ignoreTime: true },
      ],
    });
  }
  // 4. The private side.
  if (input.mediaPrivate) {
    steps.push({
      id: "private-media",
      title: "Private media (add only)",
      ops: [
        mkdir(`${priv}/media-private`),
        { op: "chmod", mode: "700", remote: `${priv}/media-private` },
        { op: "rm-temp", remote: `${priv}/media-private` },
        { op: "mirror", local: { kind: "chronicle-media-private" }, remote: `${priv}/media-private`, delete: false, ignoreTime: true },
      ],
    });
  }
  steps.push({
    id: "private-site",
    title: "The full site",
    ops: [{ op: "mirror", local: { kind: "dist-full" }, remote: `${priv}/site`, delete: true, ignoreTime: false }],
  });
  input.shareIds.forEach((id, position) => {
    const next = `${priv}/shares/${id}.new`;
    steps.push({
      id: `private-share-${position + 1}`,
      title: `Share ${position + 1}/${input.shareIds.length}: replace the whole folder`,
      ops: [
        { op: "mirror", local: { kind: "dist-share", id }, remote: next, delete: true, ignoreTime: false },
        // Two renames, which are instant; the slow recursive removal is of the OLD copy, after the new one is live.
        { op: "mv", source: `${priv}/shares/${id}`, target: `${priv}/shares/${id}.old`, soft: true },
        { op: "mv", source: next, target: `${priv}/shares/${id}` },
        { op: "rm", remote: `${priv}/shares/${id}.old`, recursive: true },
      ],
    });
  });
  steps.push({
    id: "private-gate",
    title: "The gate's code",
    ops: [mkdir(`${priv}/gate/lib`), { op: "mirror", local: { kind: "gate-lib" }, remote: `${priv}/gate/lib`, delete: true, ignoreTime: false }],
  });
  const privateUploads = (["config.php", "users.json", "shares.json"] as const).filter(has);
  steps.push({
    id: "private-files",
    title: `Private files (${privateUploads.join(", ")})`,
    // Each file is closed (600) right after it is put.
    ops: privateUploads.flatMap((name): Op[] => [put({ kind: "private-file", name }, `${priv}/${name}`), { op: "chmod", mode: "600", remote: `${priv}/${name}` }]),
  });

  // 5. The public pages, the gate last.
  const pageOps: Op[] = [
    ...sorted(dirs, dirRank).map((name): Op => ({
      op: "mirror", local: { kind: "dist-dir", name }, remote: `${docroot}/${name}`, delete: true, ignoreTime: false,
    })),
    ...sorted(files, (name) => (name.startsWith("sitemap") ? 1 : 0)).map((name) => put({ kind: "dist-file", name }, `${docroot}/${name}`)),
  ];
  for (const name of input.removedRoutes) {
    if (!PLAIN_NAME.test(name) || name.startsWith(".") || name === "media" || name === "_astro" || FORBIDDEN_IN_DIST.has(name)) continue;
    pageOps.push({ op: "rm", remote: `${docroot}/${name}`, recursive: true });
  }
  steps.push({ id: "public-pages", title: "Pages and data (mirror, with deletion inside these folders only)", ops: pageOps });
  steps.push({
    id: "public-gate",
    title: "gate.php and .htaccess, last",
    ops: [
      put({ kind: "private-file", name: "gate.php" }, `${docroot}/gate.php`),
      { op: "chmod", mode: "644", remote: `${docroot}/gate.php` },
      put({ kind: "gate-file", name: "htaccess" }, `${docroot}/.htaccess`),
    ],
  });

  // Permissions are set where the files go up (FTP does not carry them). `state/` is made by the gate, so it may not exist yet.
  steps.push({
    id: "permissions-state",
    title: "Permissions of state/ (if the gate has made it)",
    ops: [{ op: "chmod", mode: "700", remote: `${priv}/state` }],
    tolerateFailure: true,
  });

  // Retention is over for these.
  if (deleteLater.length > 0) {
    steps.push({
      id: "delete-later",
      title: `Superseded assets past the retention period (${deleteLater.length} file(s))`,
      ops: deleteLater.map((path): Op => ({ op: "rm", remote: path.startsWith("media-private/") ? `${priv}/${path}` : `${docroot}/${path}`, recursive: false })),
    });
  }

  const violations = checkSteps(steps, config);
  if (violations.length > 0) throw new Error(`Refusing to deploy, the step list breaks its own rules:\n  ${violations.join("\n  ")}`);
  return steps;
}

/** The remote entries of `<private>/shares/` that are no live share (and no share's staging folder): ours to remove. */
export function pruneShareOps(config: DeployConfig, remoteNames: readonly string[], keep: readonly string[]): Op[] {
  const live = new Set(keep);
  const ours = /^([A-Za-z0-9_-]{21}[AQgw])(?:\.new|\.old|\.staging)?$/;
  const ops: Op[] = [];
  for (const name of remoteNames) {
    const match = ours.exec(name);
    if (match === null) continue; // not a folder this tool made: left alone
    // A live share's folder stays, and so does its staging folder: the share's upload rebuilds that one.
    if (match[1] !== undefined && live.has(match[1])) continue;
    ops.push({ op: "rm", remote: `${config.privateDir}/shares/${name}`, recursive: true });
  }
  return ops;
}

function validRemote(path: string): boolean {
  if (UNQUOTABLE.test(path) || path.startsWith("/")) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * The rules, as a list of violations (empty is fine). The tests run it over the step lists of many
 * inputs, and over hand-made steps that break each rule.
 */
export function checkSteps(steps: readonly Step[], config: DeployConfig): string[] {
  const docroot = config.docroot;
  const priv = config.privateDir;
  const inside = (path: string, root: string) => path.startsWith(`${root}/`);
  const shareFolder = (path: string) => inside(path, `${priv}/shares`) && !path.slice(priv.length + 8).includes("/");
  const problems: string[] = [];

  for (const step of steps) {
    const bad = (message: string) => problems.push(`${step.id}: ${message}`);
    for (const op of step.ops) {
      if (op.op === "prune-shares") {
        if (!op.keep.every((id) => SHARE_ID_PATTERN.test(id))) bad("prune-shares keeps a malformed id");
        continue;
      }
      const paths = op.op === "mv" ? [op.source, op.target] : [op.remote];
      const okPaths = paths.every((path) => validRemote(path) && (path === priv || inside(path, priv) || inside(path, docroot)));
      if (!okPaths) {
        bad(`${op.op} names a remote path outside the docroot and the private folder, or an unsafe one`);
        continue;
      }
      switch (op.op) {
        case "mkdir":
          break;
        case "mirror": {
          const local = op.local;
          const expected =
            local.kind === "chronicle-media" ? { remote: `${docroot}/media`, mayDelete: false }
            : local.kind === "chronicle-media-private" ? { remote: `${priv}/media-private`, mayDelete: false }
            : local.kind === "dist-full" ? { remote: `${priv}/site`, mayDelete: true }
            : local.kind === "dist-share" ? { remote: `${priv}/shares/${local.id}.new`, mayDelete: SHARE_ID_PATTERN.test(local.id) }
            : local.kind === "gate-lib" ? { remote: `${priv}/gate/lib`, mayDelete: true }
            : local.kind === "dist-dir" && local.name !== "media" && PLAIN_NAME.test(local.name)
              ? { remote: `${docroot}/${local.name}`, mayDelete: local.name !== "_astro" }
            : null;
          if (expected === null) bad(`mirror from "${local.kind}" is not allowed`);
          else if (op.remote !== expected.remote) bad(`mirror from "${local.kind}" must go to its own place, not elsewhere`);
          else if (op.delete && !expected.mayDelete) bad(`mirror from "${local.kind}" must not delete`);
          break;
        }
        case "put": {
          const local = op.local;
          const expected =
            local.kind === "dist-file" && PLAIN_NAME.test(local.name) && !local.name.endsWith(".php") ? [`${docroot}/${local.name}`]
            : local.kind === "private-file" && local.name === "gate.php" ? [`${docroot}/gate.php`]
            : local.kind === "private-file" ? [`${priv}/${local.name}`]
            : local.kind === "gate-file" && local.name === "htaccess" ? [`${docroot}/.htaccess`]
            : local.kind === "gate-file" ? [`${docroot}/media/.htaccess`, `${docroot}/_astro/.htaccess`]
            : [];
          if (!expected.includes(op.remote)) bad(`put from "${local.kind}" must go to its own place, not elsewhere`);
          break;
        }
        case "rm":
          if (op.recursive) {
            const route = inside(op.remote, docroot) ? op.remote.slice(docroot.length + 1) : "";
            const routeOk = route !== "" && !route.includes("/") && PLAIN_NAME.test(route) && !route.startsWith(".") && route !== "media" && route !== "_astro" && !FORBIDDEN_IN_DIST.has(route);
            if (!shareFolder(op.remote) && !routeOk) bad("a recursive removal is only for a folder directly inside shares/, or a page folder of the docroot");
          } else if (inside(op.remote, `${priv}/media-private`)) {
            if (!MEDIA_REL.test(op.remote.slice(priv.length + "/media-private/".length))) bad("only single media files are removed from media-private/");
          } else if (!inside(op.remote, docroot)) bad("a file removal is only for the docroot and single files of media-private/");
          else if (op.remote === `${docroot}/.htaccess` || op.remote === `${docroot}/gate.php`) bad("the gate's own files are never removed");
          break;
        case "mv": {
          const pub = `${docroot}/media/`;
          const priv2 = `${priv}/media-private/`;
          const rel = op.source.startsWith(pub) ? op.source.slice(pub.length) : op.source.slice(priv2.length);
          const media =
            (op.source === `${pub}${rel}` && op.target === `${priv2}${rel}`) || (op.source === `${priv2}${rel}` && op.target === `${pub}${rel}`);
          if (media) {
            if (!MEDIA_REL.test(rel)) bad("a media move names a path that is not a media file");
          } else if (!shareFolder(op.source) || !shareFolder(op.target)) bad("a rename is only for folders directly inside shares/, or one media file between media/ and media-private/");
          break;
        }
        case "rm-temp":
          if (op.remote !== `${docroot}/media` && op.remote !== `${priv}/media-private`) bad("temporary leftovers are only cleaned in media/ and media-private/");
          break;
        case "chmod": {
          const allowed =
            op.mode === "700" ? [priv, `${priv}/state`, `${priv}/media-private`]
            : op.mode === "600" ? ["config.php", "users.json", "shares.json"].map((name) => `${priv}/${name}`)
            : [`${docroot}/gate.php`];
          if (!allowed.includes(op.remote)) bad(`chmod ${op.mode} is not allowed on this path`);
          break;
        }
      }
    }
  }
  return problems;
}
