/**
 * `pnpm check:live`: a polite look at the live site after a deploy. A small, FIXED set of requests (at most
 * seven), one after the other with a pause between them, none of them attack-shaped: the host's firewall
 * blocked the owner's IP after bursts of probes against protected paths, so this never asks for `.htaccess`,
 * `chronicle-private`, cross-origin POSTs and the like. Pure: the request list and the verdicts; the script
 * (`scripts/check-live.ts`) does the fetching, and the tests fake the replies.
 *
 * Private paths are taken from the local index, and only the HTTP status is ever printed for them (never the
 * path or the id); the public video's row prints just its label and status too.
 */
import { robotsTxt } from "../../src/lib/build/site-env.ts";

export type LiveFacts = {
  /** `CHRONICLE_SITE_URL`. */
  siteUrl: string;
  noindex: boolean;
  /** The id of one private photo in the local index (its page is not in the public build); null when there is none. */
  privatePhotoId: string | null;
  /** The media path of that photo (`private/<year>/<file>`), served only by the gate; null when there is none. */
  privateMediaPath: string | null;
  /** True when that media path is a private video's rendition: it is asked with `Range: bytes=0-1`. */
  privateMediaRange: boolean;
  /** The first source path of the first public video in the index (`<year>/<id>.video.<hash8>.mp4`); null when there is none. */
  publicVideoPath: string | null;
};

type ProbeKind = "home" | "robots" | "login" | "public-video" | "private-page" | "private-media" | "gate";
type Probe = { kind: ProbeKind; label: string; path: string; headers?: Record<string, string> };

/** What a probe got back: the status, the headers (names in lower case) and the body. */
export type Reply = { status: number; headers: Record<string, string>; body: string };

type Row = { label: string; status: number | null; ok: boolean; notes: string[] };

export const USER_AGENT = "photo-chronicle-check";
/** The pause between two requests. */
export const PAUSE_MS = 1000;

type IndexPhoto = {
  id: string;
  visibility: string;
  variants: { jpeg: { path: string } };
  kind?: string;
  video?: { sources: readonly { path: string }[] };
};

/** The first source path of a video record, when it is one. */
function videoPathOf(record: IndexPhoto): string | null {
  return record.kind === "video" ? (record.video?.sources[0]?.path ?? null) : null;
}

/**
 * The first private photo of the index (a stable pick), as the page path its request uses; and the media path
 * of the one private-media request: the first private VIDEO's rendition (asked with a range) when there is
 * one, otherwise the private photo's JPEG.
 */
export function privateTargets(photos: readonly IndexPhoto[]): Pick<LiveFacts, "privatePhotoId" | "privateMediaPath" | "privateMediaRange"> {
  const photo = photos.find((candidate) => candidate.visibility === "private" && candidate.variants.jpeg.path.startsWith("private/"));
  if (photo === undefined) return { privatePhotoId: null, privateMediaPath: null, privateMediaRange: false };
  for (const candidate of photos) {
    const path = candidate.visibility === "private" ? videoPathOf(candidate) : null;
    if (path !== null && path.startsWith("private/")) return { privatePhotoId: photo.id, privateMediaPath: path, privateMediaRange: true };
  }
  return { privatePhotoId: photo.id, privateMediaPath: photo.variants.jpeg.path, privateMediaRange: false };
}

/** The first public video's first source path (a stable pick), for the range probe; null when there is none. */
export function publicVideoTarget(photos: readonly IndexPhoto[]): string | null {
  for (const candidate of photos) {
    const path = candidate.visibility === "public" ? videoPathOf(candidate) : null;
    if (path !== null && !path.startsWith("private/") && !path.startsWith("u/")) return path;
  }
  return null;
}

/** Two bytes of a video: the cheapest honest proof that the host answers ranges. */
const RANGE_HEADERS = { range: "bytes=0-1" };

/** The fixed request list (at most seven); the video and private ones only when the index has them. */
export function liveProbes(facts: LiveFacts): Probe[] {
  const probes: Probe[] = [
    { kind: "home", label: "home page", path: "/" },
    { kind: "robots", label: "robots.txt", path: "/robots.txt" },
    { kind: "login", label: "login page", path: "/login/" },
  ];
  if (facts.publicVideoPath !== null) probes.push({ kind: "public-video", label: "public video, range", path: `/media/${facts.publicVideoPath}`, headers: RANGE_HEADERS });
  if (facts.privatePhotoId !== null) probes.push({ kind: "private-page", label: "private page, no cookie", path: `/photo/${facts.privatePhotoId}/` });
  if (facts.privateMediaPath !== null) probes.push({ kind: "private-media", label: "private media, no cookie", path: `/media/${facts.privateMediaPath}`, ...(facts.privateMediaRange ? { headers: RANGE_HEADERS } : {}) });
  probes.push({ kind: "gate", label: "gate.php", path: "/gate.php" });
  return probes;
}

/** The problems of one reply, empty when it is what the deploy promises. */
export function evaluate(probe: Probe, reply: Reply, facts: LiveFacts): string[] {
  const expectStatus = (status: number) => (reply.status === status ? [] : [`expected ${status}`]);
  switch (probe.kind) {
    case "home": {
      const problems = expectStatus(200);
      const hasNoindex = /<meta\s+name="robots"\s+content="noindex, nofollow"\s*\/?>/.test(reply.body);
      if (facts.noindex && !hasNoindex) problems.push("no noindex meta (CHRONICLE_NOINDEX=1)");
      if (!facts.noindex && hasNoindex) problems.push("noindex meta, but CHRONICLE_NOINDEX is not set");
      const canonical = /<link\s+rel="canonical"\s+href="([^"]*)"/.exec(reply.body)?.[1];
      if (canonical !== `${facts.siteUrl}/`) problems.push("canonical is not the site URL");
      if (!reply.headers["x-frame-options"]) problems.push("no X-Frame-Options");
      if (!reply.headers["strict-transport-security"]) problems.push("no HSTS");
      return problems;
    }
    case "robots":
      return [...expectStatus(200), ...(reply.body === robotsTxt(facts.siteUrl, facts.noindex) ? [] : ["does not match the environment"])];
    case "login":
      return expectStatus(200);
    case "public-video": {
      const problems = expectStatus(206);
      if (!/^bytes 0-1\/\d+$/.test(reply.headers["content-range"] ?? "")) problems.push("content-range is not bytes 0-1/<size>");
      if (!(reply.headers["content-type"] ?? "").startsWith("video/mp4")) problems.push("content-type is not video/mp4");
      if (reply.body.length !== 2) problems.push("body is not 2 bytes");
      return problems;
    }
    case "private-page":
    case "private-media":
    case "gate":
      return expectStatus(404);
  }
}

/**
 * Makes the requests one by one with `pause` between them. A request that fails (no network, a timeout) is a
 * failed row, never retried: this check must not add to a host that is already unhappy.
 */
export async function runLiveCheck(
  facts: LiveFacts,
  fetchReply: (path: string, headers?: Record<string, string>) => Promise<Reply>,
  pause: () => Promise<void>,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (const [position, probe] of liveProbes(facts).entries()) {
    if (position > 0) await pause();
    try {
      const reply = await fetchReply(probe.path, probe.headers);
      const notes = evaluate(probe, reply, facts);
      rows.push({ label: probe.label, status: reply.status, ok: notes.length === 0, notes });
    } catch (error) {
      rows.push({ label: probe.label, status: null, ok: false, notes: [`no response (${error instanceof Error ? error.name : "error"})`] });
    }
  }
  return rows;
}

/** A short pass/fail table. */
export function renderRows(rows: readonly Row[]): string {
  const width = Math.max(...rows.map((row) => row.label.length));
  return rows
    .map((row) => `${row.ok ? "PASS" : "FAIL"}  ${row.label.padEnd(width)}  ${row.status === null ? "---" : String(row.status)}${row.notes.length > 0 ? `  ${row.notes.join("; ")}` : ""}`)
    .join("\n");
}
