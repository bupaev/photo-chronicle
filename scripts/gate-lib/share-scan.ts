/**
 * The leak scan of the share builds (`dist-shares/<id>/site/`), for `pnpm check:leaks` and for `pnpm deploy`
 * before it uploads them. A share's build is a public site plus the photos of the shared item, so the
 * scan is the public one with exactly those photos allowed: another private photo's id or hash, a
 * person's name, an unlisted slug, another share's id and the media-private folder are still leaks.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { shareView } from "../../src/lib/audience.ts";
import type { ChronicleIndex } from "../../src/lib/schema.ts";
import type { ShareRecord } from "../../src/lib/shares.ts";
import { buildNeedles, isTextFile, scanShareText, shareNeedles } from "../leaks.ts";
import type { Leak } from "../leaks.ts";

type Needles = ReturnType<typeof buildNeedles>;

async function walkFiles(root: string, prefix = ""): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) files.push(...(await walkFiles(root, relative)));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

/** Every share that has a build in `distRoot`; `scanned` counts the text files read. */
export async function scanShareBuilds(
  index: ChronicleIndex,
  needles: Needles,
  shares: readonly ShareRecord[],
  distRoot: string,
  allIds: readonly string[],
): Promise<{ leaks: Leak[]; builds: number; scanned: number }> {
  const leaks: Leak[] = [];
  let builds = 0;
  let scanned = 0;
  for (const share of shares) {
    const site = join(distRoot, share.id, "site");
    const files = await walkFiles(site).catch(() => null);
    if (files === null) continue;
    builds += 1;
    const where = `dist-shares/${share.id}/site`;
    let view;
    try {
      view = shareView(index, { kind: share.kind, id: share.target });
    } catch {
      leaks.push({ kind: "share-build", file: where, needle: "its target is gone or unlisted: this share must be revoked (pnpm share revoke), not deployed" });
      continue;
    }
    const own = shareNeedles(needles, view.photos.filter((photo) => photo.visibility !== "public"));
    const others = allIds.filter((id) => id !== share.id);
    for (const file of files) {
      if (!isTextFile(file)) continue;
      scanned += 1;
      leaks.push(...scanShareText(`${where}/${file}`, await readFile(join(site, file), "utf8"), own, others));
    }
  }
  return { leaks, builds, scanned };
}
