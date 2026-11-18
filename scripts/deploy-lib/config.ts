/**
 * The settings of `pnpm deploy` (docs/publishing.md, "Deploying with pnpm deploy"): where the FTPS
 * host is and which folders of its FTP root are the docroot and the private folder. The password is
 * not here and never in the environment of this process: it comes from the macOS Keychain
 * (`keychain.ts`) and goes to lftp through its own environment.
 *
 * Every value ends up inside an lftp script, so each is checked against a narrow alphabet.
 */

export type DeployConfig = {
  /** `CHRONICLE_FTP_HOST`: a host name or an IP address, port 21 (explicit TLS). */
  host: string;
  /** `CHRONICLE_FTP_USER`. */
  user: string;
  /** `CHRONICLE_FTP_DOCROOT` (default `public_html`): the web-served folder, relative to the FTP root. */
  docroot: string;
  /** `CHRONICLE_FTP_PRIVATE` (default `chronicle-private`): the folder outside the docroot. */
  privateDir: string;
  /** `CHRONICLE_FTP_PARALLEL` (1 to 4, default 3): parallel transfers of a mirror, and the most connections lftp may open. */
  parallel: number;
};

const PARALLEL_DEFAULT = 3;
const PARALLEL_MAX = 4;

const HOST = /^[A-Za-z0-9][A-Za-z0-9.:-]*$/;
const USER = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;
const REMOTE_DIR = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

function remoteDir(name: string, value: string): string {
  if (!REMOTE_DIR.test(value) || value.split("/").some((part) => part === "." || part === "..")) {
    throw new Error(`${name} must be a relative folder of the FTP root such as "public_html": letters, digits, . _ - and / only, no "..".`);
  }
  return value;
}

function parseParallel(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value) return PARALLEL_DEFAULT;
  const number = /^[0-9]+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(number) || number < 1 || number > PARALLEL_MAX) {
    throw new Error(`CHRONICLE_FTP_PARALLEL must be a whole number from 1 to ${PARALLEL_MAX} (the host's firewall counts connections); got "${value}".`);
  }
  return number;
}

/** @throws when a setting is missing or malformed; the message names the variable, never a value that could be a secret. */
export function parseDeployConfig(env: NodeJS.ProcessEnv): DeployConfig {
  const host = env["CHRONICLE_FTP_HOST"]?.trim() ?? "";
  const user = env["CHRONICLE_FTP_USER"]?.trim() ?? "";
  if (host === "") throw new Error("CHRONICLE_FTP_HOST is not set (the FTP host name or IP address; see .env.example).");
  if (!HOST.test(host)) throw new Error("CHRONICLE_FTP_HOST must be a bare host name or IP address: no scheme, port or path.");
  if (user === "") throw new Error("CHRONICLE_FTP_USER is not set (the FTP user; see .env.example).");
  if (!USER.test(user)) throw new Error("CHRONICLE_FTP_USER has characters that are not allowed (letters, digits, . _ - @).");
  const docroot = remoteDir("CHRONICLE_FTP_DOCROOT", env["CHRONICLE_FTP_DOCROOT"]?.trim() || "public_html");
  const privateDir = remoteDir("CHRONICLE_FTP_PRIVATE", env["CHRONICLE_FTP_PRIVATE"]?.trim() || "chronicle-private");
  const within = (inner: string, outer: string) => inner === outer || inner.startsWith(`${outer}/`);
  if (within(docroot, privateDir) || within(privateDir, docroot)) {
    throw new Error("CHRONICLE_FTP_DOCROOT and CHRONICLE_FTP_PRIVATE must be separate folders, neither inside the other: the private folder must not be web-served.");
  }
  return { host, user, docroot, privateDir, parallel: parseParallel(env["CHRONICLE_FTP_PARALLEL"]) };
}
