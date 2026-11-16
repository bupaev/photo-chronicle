import { createReadStream } from "node:fs";
import { mkdir, rm, stat, symlink } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { chronicleMediaDir } from "../src/lib/chronicle-paths.ts";

const CONTENT_TYPES: Record<string, string> = {
  ".avif": "image/avif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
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

async function serveMedia(
  root: string,
  req: IncomingMessage,
  res: ServerResponse,
  next: Next,
): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") return next();

  const file = resolveMediaFile(root, req.url ?? "/");
  const contentType = file ? CONTENT_TYPES[extname(file).toLowerCase()] : undefined;
  if (!file || !contentType) return notFound(res);

  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return notFound(res);

  res.statusCode = 200;
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Length", info.size);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
}

/** Connect middleware; an unexpected failure goes to `next` instead of a rejected promise. */
export function createMediaHandler(root: string) {
  return (req: IncomingMessage, res: ServerResponse, next: Next): void => {
    serveMedia(root, req, res, next).catch(next);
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
        server.middlewares.use("/media", createMediaHandler(root));
      },
      "astro:build:done": async ({ dir }) => {
        if (process.env["CHRONICLE_LINK_MEDIA"] !== "1") return;
        const outDir = fileURLToPath(dir);
        const link = join(outDir, "media");
        await mkdir(outDir, { recursive: true });
        await rm(link, { recursive: true, force: true });
        await symlink(chronicleMediaDir(), link, "dir");
      },
    },
  };
}
