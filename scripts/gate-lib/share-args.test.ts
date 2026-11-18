import { describe, expect, it } from "vitest";
import { newShareId } from "./shares-store.ts";
import { parseShareArgs } from "./share-args.ts";

const ID = newShareId();
const bad = (args: string[]) => expect(() => parseShareArgs(args), args.join(" ")).toThrow();

describe("parseShareArgs", () => {
  it("parses add with its options in any order, and --dev anywhere", () => {
    expect(parseShareArgs(["add", "album", "a-1"])).toEqual({
      dev: false,
      command: { name: "add", kind: "album", target: "a-1", days: undefined, note: undefined },
    });
    expect(parseShareArgs(["--dev", "add", "photo", "p 1", "--days", "30", "--note", "for a friend"]).command).toMatchObject({
      kind: "photo", target: "p 1", days: 30, note: "for a friend",
    });
    expect(parseShareArgs(["add", "story", "s", "--note=x y", "--days=2", "--dev"])).toMatchObject({
      dev: true,
      command: { kind: "story", days: 2, note: "x y" },
    });
  });

  it("leaves the range of --days to the store, but wants a whole number", () => {
    expect(parseShareArgs(["add", "album", "a", "--days", "500"]).command).toMatchObject({ days: 500 });
    for (const days of ["x", "1.5", "-3", "", "1e2", "0x10"]) bad(["add", "album", "a", "--days", days]);
  });

  it("refuses a wrong kind, a missing target, a flag as a target, unknown or repeated options, extra arguments", () => {
    bad(["add"]);
    bad(["add", "album"]);
    bad(["add", "person", "x"]);
    bad(["add", "album", "--days", "3"]);
    bad(["add", "album", "a", "extra"]);
    bad(["add", "album", "a", "--forever"]);
    bad(["add", "album", "a", "--days", "3", "--days", "4"]);
    bad(["add", "album", "a", "--note"]);
    bad(["add", "album", "a", "--days"]);
  });

  it("parses extend, revoke, list and prune", () => {
    expect(parseShareArgs(["extend", ID, "--days", "20"]).command).toEqual({ name: "extend", id: ID, days: 20 });
    expect(parseShareArgs(["revoke", ID]).command).toEqual({ name: "revoke", id: ID });
    expect(parseShareArgs(["list"]).command).toEqual({ name: "list" });
    expect(parseShareArgs(["prune", "--dev"])).toEqual({ dev: true, command: { name: "prune" } });
  });

  it("wants a well-formed share id, --days for extend, and nothing more", () => {
    bad(["extend", ID]);
    bad(["extend", "not-an-id", "--days", "3"]);
    bad(["extend", ID, "--days", "3", "--note", "x"]);
    bad(["revoke"]);
    bad(["revoke", `${ID}x`]);
    bad(["revoke", ID, "extra"]);
    bad(["revoke", ID, "--days", "3"]);
    bad(["list", "x"]);
    bad(["list", "--note", "x"]);
    bad(["prune", ID]);
  });

  it("refuses an unknown or missing command", () => {
    bad([]);
    bad(["remove", ID]);
    bad(["--dev"]);
  });

  it("never repeats an id in an error", () => {
    for (const args of [["revoke", `${ID}x`], ["extend", ID], ["revoke", ID, "extra"], ["list", ID]]) {
      try {
        parseShareArgs(args);
      } catch (error) {
        expect(String(error)).not.toContain(ID);
      }
    }
  });
});
