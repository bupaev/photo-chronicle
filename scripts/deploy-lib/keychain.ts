/**
 * The FTP password lives in the macOS Keychain, never in a file, an argument or the output of this
 * tool. `security find-generic-password ... -w` prints it on standard output, which is captured
 * here and handed to lftp through its environment (`lftp.ts`).
 */
import { execFile } from "node:child_process";

const KEYCHAIN_SERVICE = "photo-chronicle-ftp";

/** What the owner runs, once, themselves: `security` asks for the password without echoing it. */
export function addPasswordCommand(user: string): string {
  return `security add-generic-password -s ${KEYCHAIN_SERVICE} -a '${user}' -w`;
}

/** The same, for an item that exists: `-U` updates it in place instead of failing with "already exists". */
export function updatePasswordCommand(user: string): string {
  return `security add-generic-password -U -s ${KEYCHAIN_SERVICE} -a '${user}' -w`;
}

/** `security` exits with 44 when there is no such item. */
const ITEM_NOT_FOUND = "44";

export function readFtpPassword(user: string): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    if (process.platform !== "darwin") {
      reject(new Error("The FTP password is read from the macOS Keychain; this is not macOS."));
      return;
    }
    execFile("security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", user, "-w"], (error, stdout) => {
      if (error === null) {
        const password = stdout.replace(/\r?\n$/, "");
        if (password === "") reject(new Error(`The Keychain item ${KEYCHAIN_SERVICE} is empty. Set it again (it asks for the password):\n  ${addPasswordCommand(user)}`));
        else resolvePromise(password);
        return;
      }
      if (String(error.code) === ITEM_NOT_FOUND) {
        reject(new Error(`No FTP password in the Keychain for this user. Add it yourself (it asks for the password and does not show it):\n  ${addPasswordCommand(user)}`));
        return;
      }
      reject(new Error("Could not read the FTP password from the Keychain (is it locked, or was access denied?)."));
    });
  });
}
