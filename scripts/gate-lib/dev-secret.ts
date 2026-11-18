/**
 * The session secret of `pnpm gate:dev`. The local gate must never share a secret with the live one:
 * a cookie signed here would be valid there (and the other way round) for as long as the secrets
 * were equal. It has its own secret, kept in `.chronicle-private-dev/session-secret` (or given in
 * CHRONICLE_DEV_SESSION_SECRET), and refuses to start with either production key of `.env`.
 */
import { randomBytes } from "node:crypto";

/**
 * @param configured CHRONICLE_DEV_SESSION_SECRET, if set
 * @param stored the secret kept from an earlier run, if any
 * @param production the production keys of `.env` that must not be used here
 * @returns the secret to use and whether it is new (to be stored)
 */
export function resolveDevSecret(
  configured: string | undefined,
  stored: string | undefined,
  production: readonly (string | undefined)[],
): { secret: string; fresh: boolean } {
  const secret = configured?.trim() || stored?.trim() || undefined;
  if (secret === undefined) return { secret: randomBytes(32).toString("hex"), fresh: true };
  if (production.some((key) => key !== undefined && key.trim() !== "" && key.trim() === secret)) {
    throw new Error(
      "gate:dev refuses to run with the production session secret: remove CHRONICLE_DEV_SESSION_SECRET or delete .chronicle-private-dev/session-secret to get a separate one.",
    );
  }
  return { secret, fresh: false };
}
