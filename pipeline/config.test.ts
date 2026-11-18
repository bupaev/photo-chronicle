import { describe, expect, it } from "vitest";
import {
  ConfigError,
  defaultConcurrency,
  parseConfig,
  parseLightroomCatalogsRoot,
} from "./config.ts";

const env = { CHRONICLE_CONTENT_DIR: "/photos" };

describe("parseLightroomCatalogsRoot", () => {
  it("is optional and resolves the path", () => {
    expect(parseLightroomCatalogsRoot({}, "/repo")).toBeUndefined();
    expect(
      parseLightroomCatalogsRoot({ CHRONICLE_LIGHTROOM_CATALOGS: " " }, "/repo"),
    ).toBeUndefined();
    expect(
      parseLightroomCatalogsRoot({ CHRONICLE_LIGHTROOM_CATALOGS: "cats" }, "/repo"),
    ).toBe("/repo/cats");
  });
});

describe("parseConfig", () => {
  it("applies defaults and resolves paths", () => {
    const config = parseConfig([], env, "/repo");
    expect(config).toMatchObject({
      contentDir: "/photos",
      outDir: "/repo/.chronicle",
      force: false,
      verbose: false,
    });
    expect(config.concurrency).toBe(defaultConcurrency());
  });

  it("reads flags and CHRONICLE_OUT_DIR", () => {
    const config = parseConfig(
      ["--force", "--verbose", "--concurrency", "3"],
      { ...env, CHRONICLE_OUT_DIR: "out" },
      "/repo",
    );
    expect(config).toMatchObject({
      force: true,
      verbose: true,
      concurrency: 3,
      outDir: "/repo/out",
    });
  });

  it("reads the Lightroom catalogues root only when it is set", () => {
    expect(parseConfig([], env, "/repo").lightroomCatalogs).toBeUndefined();
    expect("lightroomCatalogs" in parseConfig([], env, "/repo")).toBe(false);
    expect(
      parseConfig([], { ...env, CHRONICLE_LIGHTROOM_CATALOGS: "cats" }, "/repo").lightroomCatalogs,
    ).toBe("/repo/cats");
  });

  it("requires the content dir", () => {
    expect(() => parseConfig([], {}, "/repo")).toThrow(ConfigError);
  });

  it("rejects a bad concurrency", () => {
    expect(() => parseConfig(["--concurrency", "0"], env)).toThrow(ConfigError);
    expect(() => parseConfig(["--concurrency", "x"], env)).toThrow(ConfigError);
  });
});

describe("defaultConcurrency", () => {
  it("uses half the CPUs, at least one", () => {
    expect(defaultConcurrency(14)).toBe(7);
    expect(defaultConcurrency(1)).toBe(1);
  });
});
