import { execFileSync } from "node:child_process";
import { argon2Sync } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ARGON2,
  EMPTY_USERS,
  addUser,
  hashPassword,
  listLogins,
  parseUsers,
  readUsers,
  removeUser,
  revokeUser,
  serializeUsers,
  validateLogin,
  validatePassword,
  verifyPassword,
  writeUsers,
} from "./users-store.ts";

/** Asks the local PHP (the one the gate runs on, in spirit) whether it accepts the hash. */
function phpVerify(password: string, hash: string, sodium = false): boolean {
  const code = sodium
    ? 'echo sodium_crypto_pwhash_str_verify($argv[2], $argv[1]) ? "yes" : "no";'
    : 'echo password_verify($argv[1], $argv[2]) ? "yes" : "no";';
  return (
    execFileSync("php", ["-r", code, "--", password, hash], { encoding: "utf8" }) ===
    "yes"
  );
}

describe("hashPassword", () => {
  const password = "correct horse battery staple";
  const hash = hashPassword(password);

  it("writes the standard encoded Argon2id form with the documented cost", () => {
    expect(hash).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(hashPassword(password)).not.toBe(hash); // a fresh salt each time
  });

  it("is accepted by PHP's password_verify, and only for the right password", () => {
    expect(phpVerify(password, hash)).toBe(true);
    expect(phpVerify(`${password} `, hash)).toBe(false);
    expect(phpVerify("Correct horse battery staple", hash)).toBe(false);
    expect(phpVerify("", hash)).toBe(false);
  });

  it("is accepted by libsodium, the fallback of the gate", () => {
    expect(phpVerify(password, hash, true)).toBe(true);
    expect(phpVerify("wrong password here", hash, true)).toBe(false);
  });

  it("works for non-ASCII passwords", () => {
    const unicode = "пароль-ünï-密码-🔑-long";
    expect(phpVerify(unicode, hashPassword(unicode))).toBe(true);
    expect(phpVerify(unicode.normalize("NFD"), hashPassword(unicode))).toBe(false);
  });

  it("is what PHP itself makes with the same parameters (checked the other way round)", () => {
    const phpHash = execFileSync(
      "php",
      [
        "-r",
        'echo password_hash($argv[1], PASSWORD_ARGON2ID, ["memory_cost" => 19456, "time_cost" => 2, "threads" => 1]);',
        "--",
        password,
      ],
      { encoding: "utf8" },
    );
    const match = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$([^$]+)\$([^$]+)$/.exec(phpHash);
    expect(match).not.toBeNull();
    const [, salt = "", tag = ""] = match ?? [];
    const recomputed = argon2Sync("argon2id", {
      message: password,
      nonce: Buffer.from(salt, "base64"),
      parallelism: ARGON2.parallelism,
      tagLength: ARGON2.tagLength,
      memory: ARGON2.memory,
      passes: ARGON2.passes,
    });
    expect(recomputed.toString("base64").replace(/=+$/, "")).toBe(tag);
  });

  it("has the same cost as the dummy hash the gate verifies unknown logins against", () => {
    const php = readFileSync(
      join(import.meta.dirname, "../../gate/lib/users.php"),
      "utf8",
    );
    const dummy = /const GATE_DUMMY_HASH = '([^']+)';/.exec(php)?.[1];
    expect(dummy).toBeDefined();
    expect(dummy).toMatch(
      new RegExp(
        `^\\$argon2id\\$v=19\\$m=${ARGON2.memory},t=${ARGON2.passes},p=${ARGON2.parallelism}\\$`,
      ),
    );
    expect(dummy?.split("$")[5]?.length).toBe(43); // same tag length as a real hash
  });
});

describe("verifyPassword", () => {
  it("accepts the password behind the hash and nothing else", () => {
    const hash = hashPassword("a fixture password");
    expect(verifyPassword("a fixture password", hash)).toBe(true);
    expect(verifyPassword("another password", hash)).toBe(false);
    expect(verifyPassword("a fixture password", "")).toBe(false);
    expect(verifyPassword("a fixture password", hash.replace("t=2", "t=1"))).toBe(false);
  });
});

describe("validation", () => {
  it("accepts and refuses logins", () => {
    for (const ok of ["alice", "a", "a.b-c_d", "0day", "x".repeat(32)])
      expect(validateLogin(ok)).toBe(ok);
    for (const bad of [
      "",
      "Alice",
      "-a",
      ".a",
      "a b",
      "a/b",
      "../x",
      "x".repeat(33),
      "é",
      "a\n",
      "__proto__x ",
    ]) {
      expect(() => validateLogin(bad), JSON.stringify(bad)).toThrow(/Invalid login/);
    }
  });

  it("requires at least 12 characters", () => {
    expect(() => validatePassword("short")).toThrow(/at least 12/);
    expect(() => validatePassword("12345678901")).toThrow(/at least 12/);
    expect(validatePassword("123456789012")).toBe("123456789012");
    expect(() => validatePassword("x".repeat(1025))).toThrow(/at most/);
  });
});

const HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;

describe("the users file", () => {
  const now = new Date("2026-03-01T12:00:00Z");

  it("adds, lists, revokes and removes", () => {
    let file = addUser(EMPTY_USERS, "alice", "a long enough password", now);
    file = addUser(file, "bob", "another long password", now);
    expect(listLogins(file)).toEqual(["alice", "bob"]);
    expect(file.users["alice"]).toMatchObject({ created: "2026-03-01T12:00:00.000Z" });
    expect(file.users["alice"]?.epoch).toMatch(/^[0-9a-f]{32}$/);
    expect(file.users["alice"]?.epoch).not.toBe(file.users["bob"]?.epoch);
    expect(file.users["alice"]?.hash).toMatch(/^\$argon2id\$/);

    const revoked = revokeUser(file, "alice");
    expect(revoked.users["alice"]?.epoch).toMatch(/^[0-9a-f]{32}$/);
    expect(revoked.users["alice"]?.epoch).not.toBe(file.users["alice"]?.epoch);
    expect(revoked.users["bob"]?.epoch).toBe(file.users["bob"]?.epoch);
    expect(revoked.users["alice"]?.hash).toBe(file.users["alice"]?.hash);

    expect(listLogins(removeUser(revoked, "alice"))).toEqual(["bob"]);
  });

  it("refuses a duplicate, an unknown login and a bad password", () => {
    const file = addUser(EMPTY_USERS, "alice", "a long enough password", now);
    expect(() => addUser(file, "alice", "a long enough password", now)).toThrow(
      /already exists/,
    );
    expect(() => removeUser(file, "bob")).toThrow(/no user/);
    expect(() => revokeUser(file, "bob")).toThrow(/no user/);
    expect(() => revokeUser(file, "__proto__")).toThrow(/no user/);
    expect(() => addUser(file, "carol", "short", now)).toThrow(/at least 12/);
  });

  it("never lets a removed and re-added login return to an old epoch (random ids, not counts)", () => {
    let file = addUser(EMPTY_USERS, "alice", "a long enough password", now);
    const seen = new Set([file.users["alice"]?.epoch]);
    file = revokeUser(file, "alice");
    seen.add(file.users["alice"]?.epoch);
    file = removeUser(file, "alice");
    file = addUser(file, "alice", "a long enough password", now);
    seen.add(file.users["alice"]?.epoch);
    expect(seen.size).toBe(3);
  });

  it("upgrades a version 1 file with fresh ids, which ends every old session", () => {
    const old = `{"version":1,"users":{"alice":{"hash":"${HASH}","epoch":7,"created":"x"}}}`;
    const upgraded = parseUsers(old);
    expect(upgraded.version).toBe(2);
    expect(upgraded.users["alice"]?.epoch).toMatch(/^[0-9a-f]{32}$/);
    expect(upgraded.users["alice"]?.hash).toBe(HASH);
  });

  it("round-trips, and refuses a file the gate would refuse", () => {
    const file = addUser(EMPTY_USERS, "alice", "a long enough password", now);
    expect(parseUsers(serializeUsers(file))).toEqual(file);
    for (const bad of [
      "[]",
      '{"version":3,"users":{}}',
      `{"version":2,"users":{"Alice":{"hash":"${HASH}","epoch":"${"a".repeat(32)}","created":"x"}}}`,
      `{"version":2,"users":{"alice":{"hash":"plaintext","epoch":"${"a".repeat(32)}","created":"x"}}}`,
      `{"version":2,"users":{"alice":{"hash":"${HASH}","epoch":1,"created":"x"}}}`,
      `{"version":2,"users":{"alice":{"hash":"${HASH}","epoch":"abc","created":"x"}}}`,
      // Only the CLI's own Argon2id parameters are accepted.
      `{"version":2,"users":{"alice":{"hash":"${HASH.replace("m=19456,t=2,p=1", "m=8,t=1,p=1")}","epoch":"${"a".repeat(32)}","created":"x"}}}`,
      `{"version":2,"users":{"alice":{"hash":"${HASH.replace("argon2id", "argon2i")}","epoch":"${"a".repeat(32)}","created":"x"}}}`,
      `{"version":2,"users":{"alice":{"hash":"${HASH}","epoch":"${"A".repeat(32)}","created":"x"}}}`,
    ]) {
      expect(() => parseUsers(bad), bad).toThrow();
    }
  });

  it("writes users.json readable by the owner only, and reads it back", async () => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-users-"));
    const path = join(dir, "staging", "users.json");
    expect(await readUsers(path)).toEqual(EMPTY_USERS);
    const file = addUser(EMPTY_USERS, "alice", "a long enough password", now);
    await writeUsers(path, file);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, "staging")).mode & 0o777).toBe(0o700);
    expect(await readUsers(path)).toEqual(file);
    // No temporary file is left behind, and a second write replaces the first.
    await writeUsers(path, revokeUser(file, "alice"));
    expect(readdirSync(join(dir, "staging"))).toEqual(["users.json"]);
  });

  it("makes a file the PHP gate accepts, and a hash that logs in", () => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-users-"));
    const path = join(dir, "users.json");
    const file = addUser(EMPTY_USERS, "alice", "a long enough password", now);
    execFileSync("php", [
      "-r",
      `file_put_contents($argv[1], $argv[2]);`,
      "--",
      path,
      serializeUsers(file),
    ]);
    const code = `
      declare(strict_types=1);
      require $argv[1] . "/token.php"; require $argv[1] . "/users.php";
      $users = gate_load_users($argv[2]);
      echo gate_verify_password("a long enough password", $users["alice"]["hash"]) ? "yes" : "no";
      echo $users["alice"]["epoch"] === $argv[3] ? "yes" : "no";`;
    const out = execFileSync(
      "php",
      ["-r", code, "--", join(import.meta.dirname, "../../gate/lib"), path, file.users["alice"]?.epoch ?? ""],
      { encoding: "utf8" },
    );
    expect(out).toBe("yesyes");
  });
});
