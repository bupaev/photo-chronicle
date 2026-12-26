import { createReadStream } from "node:fs";
import { mkdir, readdir, realpath, rm, stat, symlink } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { currentAudience } from "../src/lib/build/audience.ts";
import { chronicleMediaDir, chroniclePrivateMediaDir } from "../src/lib/build/chronicle-paths.ts";

const CONTENT_TYPES: Record<string, string> = {
  ".avif": "image/avif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
};

type Next = (error?: unknown) => void;

function notFound(res: ServerResponse): void {
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("Not found");
}

/** Resolves a request path inside `root`, or null when it escapes it or is malformed. */
export function resolveMediaFile(root: string, requestPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath.split("?")[0] ?? "");
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const file = resolve(root, `.${decoded.startsWith("/") ? decoded : `/${decoded}`}`);
  return file.startsWith(root + sep) ? file : null;
}

/**
 * Whether `file` really lies inside `root`: both are resolved with `realpath`, so a symbolic link
 * inside the media folder that points out of it (to the index, to another photo folder, to a
 * secret) is not followed.
 */
export async function realInside(root: string, file: string): Promise<boolean> {
  try {
    const [realRoot, realFile] = await Promise.all([realpath(root), realpath(file)]);
    return realFile.startsWith(realRoot + sep);
  } catch {
    return false;
  }
}

/** A file to try and the root it must really be inside. */
type Candidate = { root: string; file: string };

/** Where to look for a request: the public root, and nothing else. */
type Finder = (requestPath: string) => Promise<Candidate[]>;

export const publicOnly = (root: string): Finder => async (requestPath) => {
  const file = resolveMediaFile(root, requestPath);
  return file ? [{ root, file }] : [];
};

/**
 * The local "see everything" preview (`CHRONICLE_AUDIENCE=full`, dev only): a request is looked up
 * in the public root, the private root and every unlisted section folder, with and without the
 * audience prefix, so that the pages that name a private file and the browser-built URLs of the
 * grid (id, year, hash and the tuple's `dir`) both find it.
 */
const everything = (mediaRoot: string, privateRoot: string): Finder => async (requestPath) => {
  const sections = await readdir(join(mediaRoot, "u")).catch(() => []);
  const roots = [mediaRoot, privateRoot, ...sections.map((slug) => join(mediaRoot, "u", slug))];
  const bare = requestPath.replace(/^\/(?:private|u\/[A-Za-z0-9_-]{22})\//, "/");
  return roots.flatMap((root) =>
    [requestPath, bare].flatMap((path) => {
      const file = resolveMediaFile(root, path);
      return file ? [{ root, file }] : [];
    }),
  );
};

async function firstFile(candidates: readonly Candidate[]): Promise<{ file: string; size: number } | null> {
  for (const { root, file } of candidates) {
    if (!(await realInside(root, file))) continue;
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) return { file, size: info.size };
  }
  return null;
}

/** What a `Range` header asks of a file of `size` bytes. */
type RangeRequest =
  | { kind: "full" }
  | { kind: "partial"; start: number; end: number }
  | { kind: "unsatisfiable" };

/**
 * Understands only a single `bytes=a-b`, `bytes=a-` or `bytes=-n` (the end is clamped to the file). Anything else,
 * several ranges, another unit or a malformed header, is answered with the whole file, as the login gate does.
 */
export function parseRange(header: string | undefined, size: number): RangeRequest {
  const match = header === undefined ? null : /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return { kind: "full" };
  const [, first = "", last = ""] = match;
  if (first === "" && last === "") return { kind: "full" };
  if (first === "") {
    const count = Number(last);
    if (count === 0 || size === 0) return { kind: "unsatisfiable" };
    return { kind: "partial", start: Math.max(0, size - count), end: size - 1 };
  }
  const start = Number(first);
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (start >= size) return { kind: "unsatisfiable" };
  if (end < start) return { kind: "full" };
  return { kind: "partial", start, end };
}

async function serveMedia(
  find: Finder,
  req: IncomingMessage,
  res: ServerResponse,
  next: Next,
): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") return next();

  const found = await firstFile(await find(req.url ?? "/"));
  const contentType = found ? CONTENT_TYPES[extname(found.file).toLowerCase()] : undefined;
  if (!found || !contentType) return notFound(res);
  const { file, size } = found;

  res.setHeader("Content-Type", contentType);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  // No ETag exists, so any If-Range is a mismatch: the whole file.
  const range =
    req.headers["if-range"] === undefined ? parseRange(req.headers.range, size) : { kind: "full" as const };
  if (range.kind === "unsatisfiable") {
    res.statusCode = 416;
    res.setHeader("Content-Range", `bytes */${size}`);
    res.end();
    return;
  }
  const partial = range.kind === "partial";
  res.statusCode = partial ? 206 : 200;
  const start = partial ? range.start : 0;
  const end = partial ? range.end : size - 1;
  if (partial) res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
  res.setHeader("Content-Length", size === 0 ? 0 : end - start + 1);
  if (req.method === "HEAD" || size === 0) {
    res.end();
    return;
  }
  createReadStream(file, { start, end })
    .on("error", () => res.destroy())
    .pipe(res);
}

/** Connect middleware; an unexpected failure goes to `next` instead of a rejected promise. */
export function createMediaHandler(find: Finder) {
  return (req: IncomingMessage, res: ServerResponse, next: Next): void => {
    serveMedia(find, req, res, next).catch(next);
  };
}

/**
 * Serves the pipeline media folder at `/media` in `astro dev`. With
 * `CHRONICLE_LINK_MEDIA=1` a build also symlinks `dist/media` to that folder, so that
 * `astro preview` (which cannot be extended) can show photos (`pnpm preview:local`).
 */
export function chronicleMedia(): AstroIntegration {
  return {
    name: "chronicle-media",
    hooks: {
      "astro:server:setup": ({ server }) => {
        const root = chronicleMediaDir();
        const forAll = publicOnly(root);
        const forSignedIn = everything(root, chroniclePrivateMediaDir());
        // Asked for every file: signing in on the dev server changes the answer.
        const find: Finder = (path) =>
          currentAudience(true) === "full" ? forSignedIn(path) : forAll(path);
        server.middlewares.use("/media", createMediaHandler(find));
      },
      "astro:build:done": async ({ dir }) => {
        if (process.env["CHRONICLE_LINK_MEDIA"] !== "1") return;
        // The full and the share builds are served by the gate, which has its own media routes; they link nothing.
        if (currentAudience(false) !== "public") return;
        const outDir = fileURLToPath(dir);
        const link = join(outDir, "media");
        await mkdir(outDir, { recursive: true });
        await rm(link, { recursive: true, force: true });
        await symlink(chronicleMediaDir(), link, "dir");
      },
    },
  };
}
