/**
 * lftp around the step list of `steps.ts`: the script text, the settings that make the connection
 * FTPS-only and certificate-checked, the redaction of what must not reach a terminal, and the one
 * place that starts the process. The password is never in a script or a command line: lftp reads it
 * from its own environment (`open --env-password`, `LFTP_PASSWORD`), and the commands go to lftp on
 * its standard input, so neither shows up in `ps`.
 *
 * ONE lftp process, so ONE FTP login, runs the whole deploy (`startLftp`): the host's firewall counts
 * logins and connections, and a login per step (or a retried wrong password) got the owner's IP blocked.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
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

/**
 * A regular expression that no server reply matches (`^` in the middle of a pattern can never hold).
 * lftp retries a 530 reply to PASS when its text matches `ftp:retry-530`; its default matches phrases such
 * as "too many" and "try later", and an empty pattern may match everything. A refused login must stop the
 * deploy at once (man lftp: ftp:retry-530, ftp:retry-530-anonymous).
 */
const NEVER_MATCHES = "a^b";

/**
 * Everything that makes the connection safe and gentle, and keeps lftp from writing its own logs of what it does.
 * - `net:max-retries 1` is "no retries" (man lftp: "1 means no retries"; 0 would be unlimited). It counts
 *   sequential failed tries of every operation, logins and transfers alike, so they cannot be separated: no
 *   retries at all. A failed deploy is safe to run again, a hammering one gets the IP blocked.
 * - `net:persist-retries 0`: no hard error (a 5xx) is ignored and retried.
 * - `net:connection-limit` equals `mirror --parallel`: never more connections than the transfers use.
 * - Timeouts are modest: a dead host is reported in about 20 s, and nothing waits minutes for a reconnect.
 */
export function lftpSettings(parallel: number): string[] {
  return [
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
    "set net:max-retries 1",
    "set net:persist-retries 0",
    `set ftp:retry-530 "${NEVER_MATCHES}"`,
    `set ftp:retry-530-anonymous "${NEVER_MATCHES}"`,
    "set dns:max-retries 1",
    "set net:timeout 20",
    "set net:reconnect-interval-base 10",
    `set net:connection-limit ${parallel}`,
    "set mirror:require-source true",
    // An upload goes to `.in.<name>` and is renamed when it is complete, so a partial file is never visible
    // under its real name (immutable media names would otherwise serve a truncated video). The docroot's
    // dotfile rule (gate/htaccess) answers 403 to a name with a leading dot while it is there.
    "set xfer:use-temp-file yes",
    "set xfer:temp-file-name .in.*",
    "set xfer:log no",
    "set cmd:save-cwd-history no",
    "set cmd:save-rl-history no",
  ];
}

const FTP_PORT = 21;

/** A word of an lftp script. The paths are checked (`steps.ts`) to hold no quote, backslash or line break. */
function quote(text: string): string {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

export function openCommand(config: DeployConfig): string {
  return `open --env-password -u ${quote(config.user)} -p ${FTP_PORT} ${quote(config.host)}`;
}

type RenderMode = { dryRun: boolean; verbose: boolean; parallel: number };

export function renderOp(op: Op, places: LocalPlaces, mode: RenderMode): string {
  switch (op.op) {
    case "mkdir": return `mkdir -p -f ${quote(op.remote)}`;
    case "mirror": {
      const flags = ["-R", `--parallel=${mode.parallel}`, "--no-perms", ...(op.delete ? ["--delete"] : []), ...(op.ignoreTime ? ["--ignore-time"] : []),
        ...(mode.dryRun ? ["--dry-run"] : []), ...(mode.verbose ? ["-v"] : [])];
      return `mirror ${flags.join(" ")} ${quote(resolveLocal(op.local, places))} ${quote(op.remote)}`;
    }
    case "put": return `put ${quote(resolveLocal(op.local, places))} -o ${quote(op.remote)}`;
    case "rm": return `rm ${op.recursive ? "-r " : ""}-f ${quote(op.remote)}`;
    case "mv": {
      const move = `mv ${quote(op.source)} ${quote(op.target)}`;
      // In parentheses: the commands of a step are joined with `&&`, and a soft move must not end the chain.
      return op.soft ? `(${move} || echo ${quote("  (not moved: not there, or not possible)")})` : move;
    }
    case "chmod": return `chmod ${op.mode} ${quote(op.remote)}`;
    // Only names that start with `.in.` (the temporary name of `lftpSettings`), in the year folders `<root>/<year>/` and
    // `<root>/u/<slug>/<year>/`. Soft: with nothing to remove the glob leaves `rm` without arguments, which lftp reports as usage.
    case "rm-temp": return [`${op.remote}/*/.in.*`, `${op.remote}/u/*/*/.in.*`]
      .map((pattern) => `(glob -f rm -f ${quote(pattern)} || echo "  (no temporary leftovers)")`).join(" && ");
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
    case "rm-temp": return `remove leftover .in.* temporary files under ${op.remote}`;
    case "prune-shares": return `remove the folders in shares/ that are not one of the ${op.keep.length} live share(s)`;
  }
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

/** What lftp says when the server refuses the login (a wrong password is `530 Login authentication failed`). */
const AUTH_FAILURE = /\b530\b|login (failed|incorrect|authentication)|authentication failed|not logged in/i;

/** Whether lftp's output about a failed first command is the server refusing the login. */
export function isAuthFailure(output: string): boolean {
  return AUTH_FAILURE.test(output);
}

type LoginResult = { ok: true } | { ok: false; kind: "auth" | "unreachable"; output: string };
type StepResult = {
  ok: boolean;
  /** Everything lftp printed during the step (its errors included), without the markers. */
  output: string;
  /** lftp itself ended during the step (a crash, or `cmd:fail-exit` on something unforeseen). */
  exited: boolean;
};
type SessionOptions = {
  /** The `open` command; the tests open a local folder (`file:`). */
  open?: string;
  /** The command that moves to the FTP root; the tests go to the folder they made. */
  root?: string;
};
export type LftpSession = {
  /** The one login check, before any step: moves to the FTP root and lists it. No retry. */
  login: () => Promise<LoginResult>;
  /**
   * Runs the commands of one step as a group, `(a && b && c) && echo OK || echo FAIL`: the first failing
   * command ends the step and the process goes on (the caller decides). `onLine` gets each line as it arrives.
   */
  run: (commands: readonly string[], onLine?: (line: string) => void) => Promise<StepResult>;
  /** Says `bye` and waits for lftp to end; the exit code. */
  close: () => Promise<number>;
};

/**
 * Starts the ONE lftp process of a deploy. Standard output and error are one stream (`2>&1`), so a step's
 * messages arrive in order, before the marker line that ends it. The password goes in the child's
 * environment only. The caller redacts what it prints. Rejects when lftp is not installed.
 */
export function startLftp(config: DeployConfig, password: string, parallel: number, options: SessionOptions = {}): LftpSession {
  const nonce = randomBytes(8).toString("hex");
  const OK = `__chronicle_${nonce}_ok`;
  const FAIL = `__chronicle_${nonce}_fail`;
  const child = spawn("sh", ["-c", "exec lftp --norc -f /dev/stdin 2>&1"], {
    env: { ...process.env, LFTP_PASSWORD: password },
    stdio: ["pipe", "pipe", "inherit"],
  });
  let buffered = "";
  let collected: string[] = [];
  let onLine: ((line: string) => void) | undefined;
  let waiting: ((result: { ok: boolean; exited: boolean }) => void) | undefined;
  let ended = false;
  const exit = new Promise<number>((resolveExit) => {
    child.on("close", (code) => {
      ended = true;
      resolveExit(code ?? 1);
      waiting?.({ ok: false, exited: true });
    });
  });
  child.on("error", () => undefined); // reported by `close` and by a failed step
  child.stdin.on("error", () => undefined); // lftp may exit before it has read everything

  child.stdout.on("data", (chunk: Buffer) => {
    buffered += chunk.toString();
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) {
      if (line === OK || line === FAIL) waiting?.({ ok: line === OK, exited: false });
      else {
        collected.push(line);
        onLine?.(line);
      }
    }
  });

  const send = (text: string) => { child.stdin.write(`${text}\n`); };
  const step = (commands: readonly string[], lineHandler?: (line: string) => void): Promise<StepResult> =>
    new Promise((resolveStep) => {
      if (ended) {
        resolveStep({ ok: false, output: "", exited: true });
        return;
      }
      collected = [];
      onLine = lineHandler;
      waiting = ({ ok, exited }) => {
        waiting = undefined;
        onLine = undefined;
        resolveStep({ ok, output: collected.join("\n"), exited });
      };
      send(`(${commands.join(" && ")}) && echo ${OK} || echo ${FAIL}`);
    });

  for (const line of lftpSettings(parallel)) send(line);
  send(options.open ?? openCommand(config));
  const root = options.root ?? "/";

  return {
    async login() {
      // `cd` is the first command that connects, so this is the one login; the listing proves the root is usable.
      const result = await step([`cd ${quote(root)}`, `cls -1 ${quote(root)} > /dev/null`]);
      if (result.ok) return { ok: true };
      return { ok: false, kind: isAuthFailure(result.output) ? "auth" : "unreachable", output: result.output };
    },
    // Every step starts from the FTP root inside its own group: a `cd` inside `( … )` does not outlive
    // the group in lftp, and the host logs in INSIDE the docroot, so a step without it would resolve
    // `chronicle-private/…` under `public_html/` (it did, on 2026-11-18).
    run: (commands, lineHandler) =>
      commands.length === 0 ? Promise.resolve({ ok: true, output: "", exited: false }) : step([`cd ${quote(root)}`, ...commands], lineHandler),
    async close() {
      if (!ended) send("bye");
      child.stdin.end();
      return exit;
    },
  };
}
