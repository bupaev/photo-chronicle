/**
 * `pnpm share [--dev] <command>`: share links for people without an account (docs/access-control.md,
 * phase 3). A share is the public site plus ONE private (or unlisted) album, story or photo, behind
 * `/s/<id>`, for 14 days by default and 90 at most. The shares are in `.chronicle-private/shares.json`
 * (`--dev`: `.chronicle-private-dev/`, the dev gate's own store), each one's build in
 * `dist-shares/<id>/`; docs/publishing.md says what to upload.
 *
 *     pnpm share add <album|story|photo> <id> [--days N] [--note text]
 *     pnpm share list
 *     pnpm share extend <share id> --days N
 *     pnpm share revoke <share id>
 *     pnpm share prune
 *
 * A share id is printed by `add` and `list` and nowhere else; the build's own output is not shown.
 * Nothing changes on the server until `shares.json` (and a new build's folder) is uploaded.
 */
import { siteUrl } from "../src/lib/build/site-env.ts";
import { readFile } from "node:fs/promises";
import { chronicleIndexPath } from "../src/lib/build/chronicle-paths.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { SHARE_MAX_DAYS, isActive } from "../src/lib/shares.ts";
import type { ShareRecord } from "../src/lib/shares.ts";
import { parseShareArgs } from "./gate-lib/share-args.ts";
import { buildShare, removeShareBuild, sharePlaces } from "./gate-lib/share-build.ts";
import type { SharePlaces } from "./gate-lib/share-build.ts";
import { describeReasons, describeShare } from "./gate-lib/share-report.ts";
import { addShare, extendShare, pruneShares, readShares, removeShare, updateShares } from "./gate-lib/shares-store.ts";

const ORIGIN = /^https?:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/;

/**
 * The site's address as the guest sees it. `pnpm share` is started with `.env.production` loaded when it exists, so
 * the link is the live site's `CHRONICLE_SITE_URL`; without that file (or with `--dev`) it is the local gate's address.
 */
function siteOrigin(dev: boolean): string {
  const local = `http://127.0.0.1:${process.env["CHRONICLE_GATE_DEV_PORT"] ?? 4403}`;
  const live = siteUrl(); // also refuses the retired CHRONICLE_SITE_ORIGIN
  const value = dev || process.env["CHRONICLE_SITE_URL"]?.trim() === undefined ? local : live;
  if (!ORIGIN.test(value)) {
    throw new Error("CHRONICLE_SITE_URL must be an origin such as https://photos.example.com (scheme and host, no path).");
  }
  return value;
}

/** `2026-12-02 14:30`, the owner's local time. */
function when(unix: number): string {
  const date = new Date(unix * 1000);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function readIndex() {
  const raw = await readFile(chronicleIndexPath(), "utf8").catch(() => null);
  if (raw === null) throw new Error('No photo index: run "pnpm pipeline" first.');
  return chronicleIndexSchema.parse(JSON.parse(raw));
}

/** What to tell the owner about the photos a share brings: how many are private, and why (counts only). */
function printReport(report: ReturnType<typeof describeShare>, label: string): void {
  if (report.leftOutUnlisted > 0) {
    const n = report.leftOutUnlisted;
    console.log(`Left out: ${n} photo${n === 1 ? "" : "s"} with ${n === 1 ? "its" : "their"} own unlisted link (a share must not carry that address).`);
  }
  if (report.alreadyPublic) {
    console.log(`Note: this ${label} is already public, so anyone can see it without the link.`);
  }
  if (report.privatePhotos === 0) {
    console.log(`None of its ${report.sharedPhotos} photo${report.sharedPhotos === 1 ? " is" : "s is"} private: the link adds nothing the public site does not show.`);
    return;
  }
  const photos = `photo${report.sharedPhotos === 1 ? "" : "s"}`;
  console.log(`${report.privatePhotos} of its ${report.sharedPhotos} ${photos} ${report.privatePhotos === 1 ? "is" : "are"} private (${describeReasons(report.byReason)}); the guest sees ${report.privatePhotos === 1 ? "it" : "them"}.`);
}

async function add(command: Extract<ReturnType<typeof parseShareArgs>["command"], { name: "add" }>, dev: boolean, places: SharePlaces): Promise<void> {
  // Everything that can be wrong is checked before the store is touched.
  const origin = siteOrigin(dev);
  const index = await readIndex();
  const report = describeShare(index, command.kind, command.target);
  const now = Math.floor(Date.now() / 1000);
  const { share } = addShare(await readShares(places.sharesFile), { kind: command.kind, target: command.target, days: command.days, note: command.note, now });
  // Built first, from a store of its own: a failed build leaves nothing behind. Then the record is added
  // to the file as it is NOW (not as it was before the build).
  await buildShare(share, places);
  await updateShares(places.sharesFile, (file) => ({ file: addShare(file, { kind: share.kind, target: share.target, note: command.note, now, id: share.id, days: command.days }).file, result: null }));
  console.log(`Shared the ${command.kind} until ${when(share.expires)}.`);
  console.log(`Link: ${origin}/s/${share.id}`);
  printReport(report, command.kind);
  console.log(dev ? "Dev store: nothing to upload." : `Upload ${places.sharesFile} (to chronicle-private/shares.json) and the folder dist-shares/${share.id}/ (to chronicle-private/shares/${share.id}/).`);
}

function list(store: { shares: ShareRecord[] }): void {
  const now = Math.floor(Date.now() / 1000);
  if (store.shares.length === 0) {
    console.log("No shares.");
    return;
  }
  const rows = store.shares.map((share) => [share.id, share.kind, share.target, share.note ?? "", when(share.expires), isActive(share, now) ? "active" : "expired"]);
  const widths = [0, 1, 2, 3, 4, 5].map((column) => Math.max(...rows.map((row) => (row[column] ?? "").length)));
  for (const row of rows) {
    console.log(row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ").trimEnd());
  }
}

async function main(): Promise<void> {
  const { dev, command } = parseShareArgs(process.argv.slice(2));
  const places = sharePlaces(dev);
  const now = Math.floor(Date.now() / 1000);

  if (command.name === "add") return add(command, dev, places);
  if (command.name === "list") return list(await readShares(places.sharesFile));

  if (command.name === "extend") {
    const { share, capped } = extendShare(await readShares(places.sharesFile), command.id, command.days, now);
    // The notice on the shared page names the date, so the build is made again, with the new expiry. Only when
    // it worked is the record changed: a failed `extend` leaves the old expiry and the old build.
    await buildShare(share, places);
    await updateShares(places.sharesFile, (file) => ({ file: extendShare(file, command.id, command.days, now).file, result: null }));
    console.log(`Now shared until ${when(share.expires)}${capped ? ` (capped at ${SHARE_MAX_DAYS} days from now)` : ""}.`);
    console.log(dev ? "Dev store: nothing to upload." : `Upload ${places.sharesFile} and this share's rebuilt folder from dist-shares/ (replace the whole folder on the host).`);
    return;
  }

  if (command.name === "revoke") {
    await updateShares(places.sharesFile, (file) => ({ file: removeShare(file, command.id).file, result: null }));
    await removeShareBuild(places.distRoot, command.id);
    console.log("Revoked: the record and the local build are removed.");
    console.log(dev ? "Dev store: nothing to upload." : `On the host: upload ${places.sharesFile} (the link stops working then), and delete chronicle-private/shares/<id>/ (the id you passed).`);
    return;
  }

  const removed = await updateShares(places.sharesFile, (file) => {
    const pruned = pruneShares(file, now);
    return { file: pruned.file, result: pruned.removed };
  });
  if (removed.length === 0) {
    console.log("No expired shares.");
    return;
  }
  for (const share of removed) await removeShareBuild(places.distRoot, share.id);
  console.log(`Removed ${removed.length} expired share${removed.length === 1 ? "" : "s"} and their builds.`);
  console.log(dev ? "Dev store: nothing to upload." : `Upload ${places.sharesFile}; on the host, delete the folders of chronicle-private/shares/ that dist-shares/ no longer has.`);
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
