import { describe, expect, it } from "vitest";
import { AUTH_COOLDOWN_MS, authFailureMessage, authFailureRecord, cooldownMessage, parseAuthFailure } from "./auth-guard.ts";

const at = (iso: string) => new Date(iso);

describe("the record of a refused login", () => {
  it("round-trips, and an unreadable record is no record", () => {
    const now = at("2026-11-18T10:00:00.000Z");
    expect(parseAuthFailure(authFailureRecord(now))?.toISOString()).toBe(now.toISOString());
    for (const text of [null, "", "not json", "null", "{}", '{"failedAt":5}', '{"failedAt":"yesterday"}']) expect(parseAuthFailure(text)).toBeNull();
  });
});

describe("cooldownMessage", () => {
  const failed = at("2026-11-18T10:00:00Z");
  it("refuses a deploy within 15 minutes and says why and how to go on", () => {
    const message = cooldownMessage(failed, at("2026-11-18T10:05:00Z"), false, "u1") ?? "";
    expect(message).toContain("refused 5 minute(s) ago");
    expect(message).toContain("blocked by the host's firewall");
    expect(message).toContain("--force-login");
    expect(message).toContain("security add-generic-password -U -s photo-chronicle-ftp -a 'u1' -w");
  });

  it("lets a deploy through after the cool-down, with --force-login, or with no record", () => {
    expect(cooldownMessage(failed, new Date(failed.getTime() + AUTH_COOLDOWN_MS), false, "u1")).toBeNull();
    expect(cooldownMessage(failed, at("2026-11-18T10:01:00Z"), true, "u1")).toBeNull();
    expect(cooldownMessage(null, at("2026-11-18T10:01:00Z"), false, "u1")).toBeNull();
    expect(cooldownMessage(failed, at("2026-11-18T09:00:00Z"), false, "u1")).toBeNull(); // a clock that went back
  });
});

describe("authFailureMessage", () => {
  it("names the Keychain item, the exact command and the risk, with no password", () => {
    const message = authFailureMessage("u1");
    expect(message).toContain("photo-chronicle-ftp");
    expect(message).toContain("security add-generic-password -U -s photo-chronicle-ftp -a 'u1' -w");
    expect(message).toContain("Repeated failed logins can get your IP blocked by the host's firewall; do not retry blindly.");
  });
});
