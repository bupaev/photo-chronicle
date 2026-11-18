/**
 * `pnpm build:shares [--dev]`: builds every active share again. Needed after `pnpm pipeline` changes
 * the index (a share is built from the index of the day it was made), and after any change to the
 * site's code. Expired shares are skipped (`pnpm share prune` removes them). Like `pnpm share`, it
 * prints no share id.
 */
import { isActive } from "../src/lib/shares.ts";
import { buildShare, sharePlaces } from "./gate-lib/share-build.ts";
import { readShares } from "./gate-lib/shares-store.ts";

async function main(): Promise<void> {
  const dev = process.argv.slice(2).includes("--dev");
  const places = sharePlaces(dev);
  const now = Math.floor(Date.now() / 1000);
  const { shares } = await readShares(places.sharesFile);
  const active = shares.filter((share) => isActive(share, now));
  if (shares.length > active.length) console.log(`Skipping ${shares.length - active.length} expired share(s); "pnpm share prune" removes them.`);
  let failed = 0;
  for (const [position, share] of active.entries()) {
    const label = `${position + 1}/${active.length} ${share.kind} ${share.target}`;
    try {
      const report = await buildShare(share, places);
      console.log(`${label}: built, ${report.privatePhotos} private photo(s) in it`);
    } catch (error) {
      failed += 1;
      console.error(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (active.length === 0) console.log("No active shares.");
  else if (!dev) {
    console.log("Upload each share's folder as a WHOLE: replace chronicle-private/shares/<id>/ on the host (upload next to it as <id>.new, delete the old, rename; never overlay, or pages that this build no longer has stay there).");
    console.log("After a release that changes who may see what, replace every active share before or with the public upload; until then a share can be switched off by uploading shares.json without it.");
  }
  if (failed > 0) process.exitCode = 1;
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
