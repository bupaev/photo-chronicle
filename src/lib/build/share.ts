import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathPrefix } from "@/lib/media-spec";
import type { ChronicleIndex } from "@/lib/schema";
import { formatDate } from "@/lib/dates";
import { SHARE_ID_PATTERN, isActive, parseShares } from "@/lib/shares";
import type { ShareRecord } from "@/lib/shares";
import { isShareBuild } from "./audience";

/**
 * The share a build is made for (`pnpm share`): `CHRONICLE_AUDIENCE=share` names it by
 * `CHRONICLE_SHARE_ID` and says where the store is (`CHRONICLE_SHARES_FILE`, default
 * `.chronicle-private/shares.json`). The build reads the record from the store itself, so the target
 * and the expiry cannot disagree with it. An unknown or expired share fails the build, and no message
 * says the id (a build log must not hold one).
 */
export function loadShare(env: NodeJS.ProcessEnv, nowSeconds: number, cwd = process.cwd()): ShareRecord {
  const id = env["CHRONICLE_SHARE_ID"]?.trim() ?? "";
  if (!SHARE_ID_PATTERN.test(id)) throw new Error("CHRONICLE_SHARE_ID is missing or is not a share id.");
  const file = resolve(cwd, env["CHRONICLE_SHARES_FILE"]?.trim() || join(env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private", "shares.json"));
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error("The shares store cannot be read; the share is unknown.");
  }
  const record = parseShares(text).shares.find((share) => share.id === id);
  if (record === undefined) throw new Error("The share is not in the shares store (revoked, or never made).");
  if (!isActive(record, nowSeconds)) throw new Error("The share has expired; extend it or prune it.");
  return record;
}

let cached: ShareRecord | undefined;

/** The share of this build; call it only when the audience is `share`. */
export function currentShare(): ShareRecord {
  cached ??= loadShare(process.env, Math.floor(Date.now() / 1000));
  return cached;
}

/** The notice of the shared item's own page: until when it is shared. Nothing on any other page, or in any other build. */
export function shareNoticeFor(pathname: string, dev: boolean): { until: string } | undefined {
  if (!isShareBuild(dev)) return undefined;
  const share = currentShare();
  const same = (a: string, b: string): boolean => {
    try {
      return decodeURIComponent(a) === decodeURIComponent(b);
    } catch {
      return a === b;
    }
  };
  if (!same(pathname, share.path)) return undefined;
  const expires = new Date(share.expires * 1000);
  const pad = (n: number): string => String(n).padStart(2, "0");
  // The owner's calendar day (the build's time zone), the way every other date of the site is formatted.
  return { until: formatDate(`${expires.getFullYear()}-${pad(expires.getMonth() + 1)}-${pad(expires.getDate())}T00:00`) };
}

/** The slugs of every unlisted section of the index: of the albums and stories, and of the photos' media folders. */
export function unlistedSlugsOf(index: ChronicleIndex): string[] {
  const slugs = new Set<string>();
  for (const entry of [...index.albums, ...index.stories]) if (entry.unlistedSlug !== undefined) slugs.add(entry.unlistedSlug);
  for (const photo of index.photos) {
    const slug = /^u\/([A-Za-z0-9_-]{22})\//.exec(pathPrefix(photo.variants.jpeg.path))?.[1];
    if (slug !== undefined) slugs.add(slug);
  }
  return [...slugs];
}

/**
 * A share build must not contain the address of an unlisted section: it would tell the guest a link
 * that outlives the share. Every text file of the build is read; one that has a slug fails the build,
 * and the message says how many files, never which slug.
 */
export async function assertNoUnlistedSlugs(dir: string, slugs: readonly string[]): Promise<void> {
  if (slugs.length === 0) return;
  let found = 0;
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && /\.(?:html?|json|xml|js|mjs|css|txt|svg|map|webmanifest)$/i.test(entry.name)) {
        const text = await readFile(path, "utf8");
        if (slugs.some((slug) => text.includes(slug) || path.includes(slug))) found += 1;
      }
    }
  };
  await walk(dir);
  if (found > 0) throw new Error(`The share build contains the address of an unlisted section in ${found} file${found === 1 ? "" : "s"}; a share must never carry one.`);
}
