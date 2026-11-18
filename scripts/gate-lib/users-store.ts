/**
 * The users of the login gate: `users.json`, which `pnpm users` edits locally and the owner uploads
 * to the server (docs/publishing.md). The gate reads it with `password_verify` (gate/lib/users.php).
 *
 * Passwords are stored as Argon2id hashes in the standard encoded form
 * (`$argon2id$v=19$m=…,t=…,p=…$salt$hash`), made here with Node's own `crypto.argon2Sync`, which PHP's
 * `password_verify` and libsodium read as they are (proved by `users-store.test.ts` with the local
 * `php`). The cost is the lowest of OWASP's recommended Argon2id settings (19 MiB, 2 passes, 1
 * lane): enough against guessing that the rate limit makes online, small enough for a shared
 * host that serves one login at a time. `gate/lib/users.php` has a dummy hash with the same
 * numbers; a test keeps them equal.
 */
import { argon2Sync, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const ARGON2 = {
  memory: 19456,
  passes: 2,
  parallelism: 1,
  tagLength: 32,
  saltLength: 16,
} as const;

/** Shorter passwords are refused: the hash is only as strong as what it hides. */
const MIN_PASSWORD_LENGTH = 12;
/** The gate refuses to verify more than this (gate/lib/users.php), so a longer one could never log in. */
const MAX_PASSWORD_LENGTH = 1024;

/** Lowercase ASCII, so there is nothing to normalise: the same pattern as gate/lib/token.php. */
const LOGIN_PATTERN = /^[a-z0-9][a-z0-9._-]{0,31}$/;

type User = { hash: string; epoch: number; created: string };
type UsersFile = { version: 1; users: Record<string, User> };

export const EMPTY_USERS: UsersFile = { version: 1, users: {} };

/** The standard base64 of the encoded hash has no padding. */
function unpadded(buffer: Buffer): string {
  return buffer.toString("base64").replace(/=+$/, "");
}

/** The Argon2id hash of `password` as a PHC string; `salt` is random unless a test fixes it. */
export function hashPassword(
  password: string,
  salt: Buffer = randomBytes(ARGON2.saltLength),
): string {
  const tag = argon2Sync("argon2id", {
    message: password,
    nonce: salt,
    parallelism: ARGON2.parallelism,
    tagLength: ARGON2.tagLength,
    memory: ARGON2.memory,
    passes: ARGON2.passes,
  });
  return `$argon2id$v=19$m=${ARGON2.memory},t=${ARGON2.passes},p=${ARGON2.parallelism}$${unpadded(salt)}$${unpadded(tag)}`;
}

export function validateLogin(login: string): string {
  if (!LOGIN_PATTERN.test(login)) {
    throw new Error(
      `Invalid login "${login}": lowercase letters, digits, ".", "_" and "-", starting with a letter or digit, at most 32 characters.`,
    );
  }
  return login;
}

export function validatePassword(password: string): string {
  if ([...password].length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The password must have at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (Buffer.byteLength(password) > MAX_PASSWORD_LENGTH) {
    throw new Error(`The password must be at most ${MAX_PASSWORD_LENGTH} bytes.`);
  }
  return password;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads what `serializeUsers` writes; anything else is an error (the gate would refuse it too). */
export function parseUsers(text: string): UsersFile {
  const data: unknown = JSON.parse(text);
  if (!isRecord(data) || data["version"] !== 1 || !isRecord(data["users"])) {
    throw new Error("users.json has an unknown format.");
  }
  const users: Record<string, User> = {};
  for (const [login, user] of Object.entries(data["users"])) {
    validateLogin(login);
    if (
      !isRecord(user) ||
      typeof user["hash"] !== "string" ||
      !user["hash"].startsWith("$argon2id$") ||
      typeof user["epoch"] !== "number" ||
      !Number.isSafeInteger(user["epoch"]) ||
      user["epoch"] < 1 ||
      typeof user["created"] !== "string"
    ) {
      throw new Error(`users.json: invalid entry for "${login}".`);
    }
    users[login] = { hash: user["hash"], epoch: user["epoch"], created: user["created"] };
  }
  return { version: 1, users };
}

export function serializeUsers(file: UsersFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** A new user. The epoch is the creation time in seconds, so a removed and re-added login never returns to an old epoch (its old sessions stay dead). */
export function addUser(
  file: UsersFile,
  login: string,
  password: string,
  now: Date = new Date(),
): UsersFile {
  validateLogin(login);
  validatePassword(password);
  if (Object.hasOwn(file.users, login)) {
    throw new Error(
      `The user "${login}" already exists. Remove it first to set a new password.`,
    );
  }
  const user: User = {
    hash: hashPassword(password),
    epoch: Math.floor(now.getTime() / 1000),
    created: now.toISOString(),
  };
  return { version: 1, users: { ...file.users, [login]: user } };
}

export function removeUser(file: UsersFile, login: string): UsersFile {
  if (!Object.hasOwn(file.users, login)) throw new Error(`There is no user "${login}".`);
  const rest = Object.entries(file.users).filter(([name]) => name !== login);
  return { version: 1, users: Object.fromEntries(rest) };
}

/** Bumps the epoch: every session cookie issued before this is dead once the file is uploaded. */
export function revokeUser(
  file: UsersFile,
  login: string,
  now: Date = new Date(),
): UsersFile {
  const user = Object.hasOwn(file.users, login) ? file.users[login] : undefined;
  if (!user) throw new Error(`There is no user "${login}".`);
  const epoch = Math.max(user.epoch + 1, Math.floor(now.getTime() / 1000));
  return { version: 1, users: { ...file.users, [login]: { ...user, epoch } } };
}

export function listLogins(file: UsersFile): string[] {
  return Object.keys(file.users).sort();
}

/** The file, or an empty list when it does not exist yet. */
export async function readUsers(path: string): Promise<UsersFile> {
  const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return text === null ? EMPTY_USERS : parseUsers(text);
}

/** Writes `text` to `path` readable by the owner only, replacing the file in one step. */
export async function writePrivateFile(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text, { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, path);
}

export async function writeUsers(path: string, file: UsersFile): Promise<void> {
  await writePrivateFile(path, serializeUsers(file));
}
