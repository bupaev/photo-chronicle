/**
 * The command line of `pnpm share`, parsed and checked before anything is touched. Errors say what is
 * wrong with the form of the command and never repeat an argument back (an id is a capability).
 */
import { SHARE_ID_PATTERN, SHARE_MAX_DAYS } from "../../src/lib/shares.ts";
import type { ShareKind } from "../../src/lib/shares.ts";

const SHARE_USAGE = `Usage:
  pnpm share [--dev] add <album|story|photo> <id> [--days N] [--note text]   (N: 1 to ${SHARE_MAX_DAYS}, default 14)
  pnpm share [--dev] list
  pnpm share [--dev] extend <share id> --days N                              (counted from now, at most ${SHARE_MAX_DAYS})
  pnpm share [--dev] revoke <share id>
  pnpm share [--dev] prune`;

type ShareCommand =
  | { name: "add"; kind: ShareKind; target: string; days: number | undefined; note: string | undefined }
  | { name: "list" }
  | { name: "extend"; id: string; days: number }
  | { name: "revoke"; id: string }
  | { name: "prune" };

type Parsed = { dev: boolean; command: ShareCommand };

function isKind(value: string | undefined): value is ShareKind {
  return value === "album" || value === "story" || value === "photo";
}

/** `--name value` or `--name=value` for the flags in `names`; the rest, in order, are the positional arguments. */
function split(args: readonly string[], names: readonly string[]): { positional: string[]; flags: Map<string, string>; dev: boolean } {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  let dev = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--dev") {
      dev = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
    if (!names.includes(name)) throw new Error(`Unknown option.\n${SHARE_USAGE}`);
    if (flags.has(name)) throw new Error(`--${name} is given twice.`);
    let value: string | undefined;
    if (equals !== -1) value = arg.slice(equals + 1);
    else {
      value = args[index + 1];
      index += 1;
    }
    if (value === undefined || value === "") throw new Error(`--${name} needs a value.`);
    flags.set(name, value);
  }
  return { positional, flags, dev };
}

function wholeNumber(text: string): number {
  if (!/^[0-9]{1,6}$/.test(text)) throw new Error("--days must be a whole number.");
  return Number(text);
}

function shareId(text: string | undefined): string {
  if (text === undefined || !SHARE_ID_PATTERN.test(text)) throw new Error(`Give the share id as shown by "pnpm share list".\n${SHARE_USAGE}`);
  return text;
}

/** @throws Error with the usage when the command is not one of the five. */
export function parseShareArgs(args: readonly string[]): Parsed {
  const { positional, flags, dev } = split(args, ["days", "note"]);
  const [name, first, second, ...extra] = positional;
  const only = (allowed: readonly string[]): void => {
    for (const flag of flags.keys()) if (!allowed.includes(flag)) throw new Error(`--${flag} does not belong to "${name}".\n${SHARE_USAGE}`);
  };
  const noMore = (): void => {
    if (extra.length > 0) throw new Error(`Too many arguments.\n${SHARE_USAGE}`);
  };

  if (name === "add") {
    only(["days", "note"]);
    noMore();
    if (first === undefined || !isKind(first) || second === undefined || second.startsWith("-")) {
      throw new Error(`"add" needs album, story or photo and the id of it.\n${SHARE_USAGE}`);
    }
    const days = flags.get("days");
    return {
      dev,
      command: {
        name,
        kind: first,
        target: second,
        days: days === undefined ? undefined : wholeNumber(days),
        note: flags.get("note"),
      },
    };
  }
  if (name === "extend") {
    only(["days"]);
    if (second !== undefined || extra.length > 0) throw new Error(`Too many arguments.\n${SHARE_USAGE}`);
    const days = flags.get("days");
    if (days === undefined) throw new Error(`"extend" needs --days N.\n${SHARE_USAGE}`);
    return { dev, command: { name, id: shareId(first), days: wholeNumber(days) } };
  }
  if (name === "revoke") {
    only([]);
    if (second !== undefined || extra.length > 0) throw new Error(`Too many arguments.\n${SHARE_USAGE}`);
    return { dev, command: { name, id: shareId(first) } };
  }
  if (name === "list" || name === "prune") {
    only([]);
    if (first !== undefined) throw new Error(`"${name}" takes no arguments.\n${SHARE_USAGE}`);
    return { dev, command: { name } };
  }
  throw new Error(SHARE_USAGE);
}
