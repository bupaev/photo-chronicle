import { describe, expect, it } from "vitest";
import { resolveDevSecret } from "./dev-secret.ts";

const PROD = "a".repeat(32) + "b".repeat(32);

describe("resolveDevSecret", () => {
  it("makes a fresh random secret when there is none", () => {
    const first = resolveDevSecret(undefined, undefined, [PROD]);
    expect(first.fresh).toBe(true);
    expect(first.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(resolveDevSecret(undefined, undefined, [PROD]).secret).not.toBe(first.secret);
  });

  it("keeps a stored secret, or the one given, and prefers the given one", () => {
    expect(resolveDevSecret(undefined, "c".repeat(64), [PROD])).toEqual({ secret: "c".repeat(64), fresh: false });
    expect(resolveDevSecret("d".repeat(64), "c".repeat(64), [PROD]).secret).toBe("d".repeat(64));
  });

  it("refuses the production secret, given or stored", () => {
    expect(() => resolveDevSecret(PROD, undefined, [PROD])).toThrow(/production/);
    expect(() => resolveDevSecret(undefined, ` ${PROD}\n`, [undefined, PROD])).toThrow(/production/);
    expect(() => resolveDevSecret("e".repeat(64), undefined, [undefined, ""])).not.toThrow();
  });
});
