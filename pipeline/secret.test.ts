import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { unlistedSecretProblem } from "./secret.ts";

describe("unlistedSecretProblem", () => {
  it("accepts what `pnpm secret:new` and openssl make", () => {
    for (let i = 0; i < 50; i++) {
      expect(unlistedSecretProblem(randomBytes(32).toString("base64url")), "base64url").toBeUndefined();
      expect(unlistedSecretProblem(randomBytes(32).toString("base64")), "base64").toBeUndefined();
      expect(unlistedSecretProblem(randomBytes(32).toString("hex")), "hex").toBeUndefined();
    }
  });

  it("refuses short, obvious and patterned values", () => {
    for (const bad of [
      "",
      "short",
      "test-secret-not-real",
      "a".repeat(64),
      "ab".repeat(40),
      "0123456789".repeat(4),
      "changeme-changeme-changeme-changeme",
      "My-Super-Password-For-Unlisted-Links-1234",
      "example-secret-value-that-is-long-enough",
      "e2e-test-secret-not-a-real-key-xxxx",
    ]) {
      expect(unlistedSecretProblem(bad), bad).toBeDefined();
    }
  });

  it("never repeats the secret in its answer", () => {
    expect(unlistedSecretProblem("hunter2-hunter2")).not.toContain("hunter2");
  });
});
