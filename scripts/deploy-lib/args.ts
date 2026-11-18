/** The command line of `pnpm deploy`. */

export type DeployArgs = {
  skipBuild: boolean;
  /** Print the steps and change nothing; offline unless `connect`. */
  dryRun: boolean;
  /** With `dryRun`: connect (read-only) and let lftp's own `mirror --dry-run` list the transfers. */
  connect: boolean;
  verbose: boolean;
  /** Skip, for this run, the removal of superseded files that are past the retention period. */
  keepLater: boolean;
  /** Log in although the last deploy was refused at login less than 15 minutes ago (`auth-guard.ts`). */
  forceLogin: boolean;
  /** After a successful deploy, run the polite live check (`pnpm check:live`). */
  check: boolean;
};

const USAGE = "Usage: pnpm run deploy [--skip-build] [--dry-run [--connect]] [--verbose] [--keep-later] [--force-login] [--check]";

export function parseDeployArgs(argv: readonly string[]): DeployArgs {
  const args: DeployArgs = { skipBuild: false, dryRun: false, connect: false, verbose: false, keepLater: false, forceLogin: false, check: false };
  for (const arg of argv) {
    if (arg === "--skip-build") args.skipBuild = true;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--connect") args.connect = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg === "--keep-later") args.keepLater = true;
    else if (arg === "--force-login") args.forceLogin = true;
    else if (arg === "--check") args.check = true;
    else if (arg === "--delete-later") continue; // the old opt-in: what it asked for now happens on every run
    else throw new Error(`Unknown argument "${arg}". ${USAGE}`);
  }
  if (args.connect && !args.dryRun) throw new Error(`--connect only makes sense with --dry-run. ${USAGE}`);
  return args;
}
