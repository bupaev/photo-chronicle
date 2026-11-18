import { describe, expect, it } from "vitest";
import { addPasswordCommand, updatePasswordCommand } from "./keychain.ts";

describe("addPasswordCommand", () => {
  it("is the exact command the owner runs, with no password in it", () => {
    expect(addPasswordCommand("u123456789.demo")).toBe("security add-generic-password -s photo-chronicle-ftp -a 'u123456789.demo' -w");
  });
});

describe("updatePasswordCommand", () => {
  it("updates the item in place", () => {
    expect(updatePasswordCommand("u1")).toBe("security add-generic-password -U -s photo-chronicle-ftp -a 'u1' -w");
  });
});
