/**
 * A refused FTP login is not retried, and the next deploy waits (docs/publishing.md, "If the host blocks
 * your IP"): the host's firewall blocks an address after several failed logins, and the owner's address
 * was blocked that way. The failure time is kept in the deploy state; a deploy within the cool-down
 * refuses to start unless `--force-login` says the password was fixed. Pure; `deploy.ts` reads and
 * writes the file.
 */
import { updatePasswordCommand } from "./keychain.ts";

/** How long after a refused login a new deploy will not try to log in. */
export const AUTH_COOLDOWN_MS = 15 * 60 * 1000;

export const AUTH_FAILURE_FILE = "last-auth-failure.json";

export function authFailureRecord(now: Date): string {
  return `${JSON.stringify({ failedAt: now.toISOString() }, null, 2)}\n`;
}

/** The time of the recorded failure; null for no record, or one that cannot be read (never a reason to block). */
export function parseAuthFailure(text: string | null): Date | null {
  if (text === null) return null;
  try {
    const failedAt: unknown = (JSON.parse(text) as { failedAt?: unknown } | null)?.failedAt;
    const date = typeof failedAt === "string" ? new Date(failedAt) : null;
    return date === null || Number.isNaN(date.getTime()) ? null : date;
  } catch {
    return null;
  }
}

/** The reason not to log in now, or null. */
export function cooldownMessage(failedAt: Date | null, now: Date, forceLogin: boolean, user: string): string | null {
  if (failedAt === null || forceLogin) return null;
  const waited = now.getTime() - failedAt.getTime();
  if (waited < 0 || waited >= AUTH_COOLDOWN_MS) return null;
  const minutes = Math.ceil((AUTH_COOLDOWN_MS - waited) / 60_000);
  return [
    `Refusing to deploy: the last login was refused ${Math.max(1, Math.round(waited / 60_000))} minute(s) ago.`,
    "Repeated failed logins can get your IP blocked by the host's firewall, so a new deploy waits.",
    `Fix the password first, then run with --force-login (or wait about ${minutes} more minute(s)):`,
    `  ${updatePasswordCommand(user)}`,
  ].join("\n");
}

/** What to print when the login is refused. */
export function authFailureMessage(user: string): string {
  return [
    "The FTP login was refused (530). The password in the Keychain item photo-chronicle-ftp is wrong. Fix it (it asks for the password and does not show it):",
    `  ${updatePasswordCommand(user)}`,
    "Repeated failed logins can get your IP blocked by the host's firewall; do not retry blindly.",
    "Nothing was uploaded and nothing was retried. The next deploy waits 15 minutes unless you pass --force-login.",
  ].join("\n");
}
