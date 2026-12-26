import { describe, expect, it } from "vitest";
import { addUser, EMPTY_USERS, serializeUsers } from "../scripts/gate-lib/users-store.ts";
import { checkDevLogin, isOwnForm } from "./chronicle-dev-login.ts";

const PASSWORD = "a fixture password";
const store = serializeUsers(addUser(EMPTY_USERS, "ada", PASSWORD));

describe("checkDevLogin", () => {
  it("accepts a user of any of the stores", () => {
    expect(checkDevLogin([store], "ada", PASSWORD)).toBe(true);
    expect(checkDevLogin([serializeUsers(EMPTY_USERS), store], "ada", PASSWORD)).toBe(true);
  });

  it("refuses a wrong password, an unknown login and an inherited name", () => {
    expect(checkDevLogin([store], "ada", `${PASSWORD}!`)).toBe(false);
    expect(checkDevLogin([store], "ada", "")).toBe(false);
    expect(checkDevLogin([store], "boris", PASSWORD)).toBe(false);
    expect(checkDevLogin([store], "constructor", PASSWORD)).toBe(false);
  });

  it("refuses everybody without a store", () => {
    expect(checkDevLogin([], "ada", PASSWORD)).toBe(false);
  });
});

describe("isOwnForm", () => {
  it("accepts only a form of the same origin", () => {
    const host = "localhost:4321";
    expect(isOwnForm({ host, origin: "http://localhost:4321" })).toBe(true);
    expect(isOwnForm({ host, origin: "http://example.com" })).toBe(false);
    expect(isOwnForm({ host, origin: "null" })).toBe(false);
    expect(isOwnForm({ host })).toBe(false);
  });
});
