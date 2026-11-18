/**
 * `pnpm users <command>`: the users of the login gate, in `.chronicle-private/users.json` (a local
 * staging folder that mirrors `~/chronicle-private/` on the server; docs/publishing.md says how
 * to upload it). Passwords are asked for on the terminal without echo, never taken from an argument
 * or the environment, and never printed.
 *
 *     pnpm users [--dev] add <login>   asks for the password twice (at least 12 characters)
 *     pnpm users remove <login>
 *     pnpm users list              logins only
 *     pnpm users revoke <login>    ends every session of the user (their old cookies stop working)
 *
 * Upload `users.json` afterwards: nothing changes on the server until you do.
 */
import { join, resolve } from "node:path";
import {
  addUser,
  listLogins,
  readUsers,
  removeUser,
  revokeUser,
  validateLogin,
  writeUsers,
} from "./gate-lib/users-store.ts";

const USAGE = "Usage: pnpm users [--dev] add|remove|revoke <login>   |   pnpm users [--dev] list";

/** Reads a line from the terminal without showing it. */
function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) {
    return Promise.reject(
      new Error("The password is asked for on a terminal; run this in one."),
    );
  }
  stdout.write(question);
  return new Promise((resolvePrompt, reject) => {
    let typed = "";
    const finish = (): void => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      stdout.write("\n");
    };
    const onData = (chunk: Buffer): void => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\r" || character === "\n" || character === "\u0004") {
          finish();
          resolvePrompt(typed);
          return;
        }
        if (character === "\u0003") {
          finish();
          reject(new Error("Cancelled."));
          return;
        }
        if (character === "\u007f" || character === "\b") typed = typed.slice(0, -1);
        else if (character >= " ") typed += character;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  // --dev: the users of `pnpm gate:dev`, a store of its own that never reaches the server.
  const dev = args.includes("--dev");
  const [command, login, ...extra] = args.filter((arg) => arg !== "--dev");
  const file = join(
    resolve(dev ? ".chronicle-private-dev" : process.env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private"),
    "users.json",
  );
  const users = await readUsers(file);

  if (command === "list" && login === undefined) {
    const logins = listLogins(users);
    console.log(logins.length === 0 ? "No users." : logins.join("\n"));
    return;
  }
  if (
    !["add", "remove", "revoke"].includes(command ?? "") ||
    login === undefined ||
    extra.length > 0
  ) {
    throw new Error(USAGE);
  }
  validateLogin(login);

  if (command === "add") {
    const password = await askHidden(`Password for ${login}: `);
    if (password !== (await askHidden("Again: ")))
      throw new Error("The two passwords differ.");
    await writeUsers(file, addUser(users, login, password));
    console.log(`Added "${login}". ${dev ? `Dev store ${file} (never uploaded).` : `Upload ${file} to the server.`}`);
  } else if (command === "remove") {
    await writeUsers(file, removeUser(users, login));
    console.log(`Removed "${login}". ${dev ? `Dev store ${file}.` : `Upload ${file}; their sessions end with it.`}`);
  } else {
    await writeUsers(file, revokeUser(users, login));
    console.log(`Revoked every session of "${login}". ${dev ? `Dev store ${file}.` : `Upload ${file} to the server.`}`);
  }
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
