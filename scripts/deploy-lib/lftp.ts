/**
 * lftp around the step list of `steps.ts`: the script text, the settings that make the connection
 * FTPS-only and certificate-checked, the redaction of what must not reach a terminal, and the one
 * place that starts the process. The password is never in a script or a command line: lftp reads it
 * from its own environment (`open --env-password`, `LFTP_PASSWORD`), and the script goes to lftp on
 * its standard input, so neither shows up in `ps`.
 */
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import type { DeployConfig } from "./config.ts";
import type { LocalSource, Op } from "./steps.ts";

export type LocalPlaces = {
  dist: string;
  distFull: string;
  distShares: string;
  media: string;
  mediaPrivate: string;
  /** `.chronicle-private/`: config.php, users.json, shares.json, gate.php. */
  staging: string;
  gate: string;
};

export function localPlaces(
  cwd: string,
  { dist, out, distShares, staging }: { dist: string; out: string; distShares: string; staging: string },
): LocalPlaces {
  return {
    dist,
    distFull: resolve(cwd, "dist-full"),
    distShares,
    media: join(out, "media"),
    mediaPrivate: join(out, "media-private"),
    staging,
    gate: resolve(cwd, "gate"),
  };
}

function resolveLocal(source: LocalSource, places: LocalPlaces): string {
  switch (source.kind) {
    case "chronicle-media": return places.media;
    case "chronicle-media-private": return places.mediaPrivate;
    case "dist-dir":
    case "dist-file": return join(places.dist, source.name);
    case "dist-full": return places.distFull;
    case "dist-share": return join(places.distShares, source.id);
    case "gate-lib": return join(places.gate, "lib");
    case "private-file": return join(places.staging, source.name);
    case "gate-file": return join(places.gate, source.name);
  }
}

/** Everything that makes the connection safe, and keeps lftp from writing its own logs of what it does. */
export const LFTP_SETTINGS: readonly string[] = [
  "set cmd:fail-exit true",
  // Explicit TLS on port 21, never plain FTP: the control and the data connection are both protected.
  "set ftp:ssl-force true",
  "set ftp:ssl-protect-data true",
  "set ftp:ssl-auth TLS",
  // The certificate chain is verified; the host name is not (the host is addressed by IP and its
  // certificate is for *.hstgr.io; docs/publishing.md).
  "set ssl:verify-certificate yes",
  "set ssl:check-hostname no",
  "set ftp:passive-mode true",
  "set net:max-retries 3",
  "set net:timeout 30",
  "set net:reconnect-interval-base 5",
  "set mirror:require-source true",
  "set xfer:log no",
  "set cmd:save-cwd-history no",
  "set cmd:save-rl-history no",
];

const FTP_PORT = 21;

/** Moves to the FTP root right after logging in; see renderScript. */
/** The exit code of a script that could not reach the FTP root: fatal even for a step that tolerates failures. */
export const FTP_ROOT_FAILED = 9;
const FTP_ROOT_COMMAND = `cd / || exit ${FTP_ROOT_FAILED}`;

/** A word of an lftp script. The paths are checked (`steps.ts`) to hold no quote, backslash or line break. */
function quote(text: string): string {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

export function openCommand(config: DeployConfig): string {
  return `open --env-password -u ${quote(config.user)} -p ${FTP_PORT} ${quote(config.host)}`;
}

type RenderMode = { dryRun: boolean; verbose: boolean };

export function renderOp(op: Op, places: LocalPlaces, mode: RenderMode): string {
  switch (op.op) {
    case "mkdir": return `mkdir -p -f ${quote(op.remote)}`;
    case "mirror": {
      const flags = ["-R", "--parallel=8", "--no-perms", ...(op.delete ? ["--delete"] : []), ...(op.ignoreTime ? ["--ignore-time"] : []),
        ...(mode.dryRun ? ["--dry-run"] : []), ...(mode.verbose ? ["-v"] : [])];
      return `mirror ${flags.join(" ")} ${quote(resolveLocal(op.local, places))} ${quote(op.remote)}`;
    }
    case "put": return `put ${quote(resolveLocal(op.local, places))} -o ${quote(op.remote)}`;
    case "rm": return `rm ${op.recursive ? "-r " : ""}-f ${quote(op.remote)}`;
    case "mv": return `mv ${quote(op.source)} ${quote(op.target)}${op.soft ? ` || echo ${quote("  (not moved: not there, or not possible)")}` : ""}`;
    case "chmod": return `chmod ${op.mode} ${quote(op.remote)}`;
    case "prune-shares": throw new Error("prune-shares has to be resolved against the remote listing first.");
  }
}

function labelLocal(source: LocalSource): string {
  switch (source.kind) {
    case "chronicle-media": return ".chronicle/media";
    case "chronicle-media-private": return ".chronicle/media-private";
    case "dist-dir":
    case "dist-file": return `dist/${source.name}`;
    case "dist-full": return "dist-full";
    case "dist-share": return `dist-shares/${source.id}`;
    case "gate-lib": return "gate/lib";
    case "private-file": return `.chronicle-private/${source.name}`;
    case "gate-file": return `gate/${source.name}`;
  }
}

/** One line about an operation for the dry run; it contains share ids (the caller redacts). */
export function describeOp(op: Op): string {
  switch (op.op) {
    case "mkdir": return `mkdir ${op.remote}`;
    case "mirror": return `mirror ${labelLocal(op.local)} -> ${op.remote} (${op.delete ? "with deletion of what is not local" : "add only"})`;
    case "put": return `upload ${labelLocal(op.local)} -> ${op.remote}`;
    case "rm": return `remove ${op.recursive ? "folder " : ""}${op.remote}`;
    case "mv": return `rename ${op.source} -> ${op.target}`;
    case "chmod": return `chmod ${op.mode} ${op.remote}`;
    case "prune-shares": return `remove the folders in shares/ that are not one of the ${op.keep.length} live share(s)`;
  }
}

export function renderScript(config: DeployConfig, commands: readonly string[], tolerateFailure = false): string {
  const settings = tolerateFailure ? LFTP_SETTINGS.map((line) => (line === "set cmd:fail-exit true" ? "set cmd:fail-exit false" : line)) : LFTP_SETTINGS;
  // Every remote path of the step list is relative to the FTP root (the website folder that holds the
  // docroot and the private folder). The host logs in with the DOCROOT as the current folder, so
  // without this the private folder would be created inside the docroot. Its own exit code keeps
  // this fatal even for a step that tolerates failures (deploy.ts).
  return [...settings, openCommand(config), FTP_ROOT_COMMAND, ...commands, "bye", ""].join("\n");
}

/** The names in `cls -1` output (one per line, directories possibly with a trailing slash). */
export function parseListing(output: string): string[] {
  return output
    .split("\n")
    .map((line) => line.trim().replace(/\/+$/, "").split("/").pop() ?? "")
    .filter((name) => name !== "" && name !== "." && name !== "..");
}

const SHARE_PATH = /(shares\/)[A-Za-z0-9_-]{21}[AQgw](?:\.(?:new|old|staging))?/g;

/** Hides share ids and the password in text that is about to be printed. */
export function redact(text: string, secrets: { shareIds?: readonly string[]; password?: string } = {}): string {
  let result = text.replace(SHARE_PATH, "$1<share>");
  for (const id of secrets.shareIds ?? []) result = result.replaceAll(id, "<share>");
  if (secrets.password) result = result.replaceAll(secrets.password, "***");
  return result;
}

type LftpResult = { code: number; stdout: string; stderr: string };

/** Runs a script; the password goes in the child's environment only. The caller redacts what it prints. */
export function runLftp(script: string, password: string): Promise<LftpResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("lftp", ["--norc", "-f", "/dev/stdin"], {
      env: { ...process.env, LFTP_PASSWORD: password },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on("error", (error: NodeJS.ErrnoException) => {
      reject(new Error(error.code === "ENOENT" ? "lftp is not installed (brew install lftp)." : error.message));
    });
    child.on("close", (code) => resolvePromise({ code: code ?? 1, stdout, stderr }));
    child.stdin.on("error", () => undefined); // lftp may exit before it has read everything
    child.stdin.end(script);
  });
}
