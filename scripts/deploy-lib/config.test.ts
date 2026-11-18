import { describe, expect, it } from "vitest";
import { parseDeployArgs } from "./args.ts";
import { parseDeployConfig } from "./config.ts";

const base = { CHRONICLE_FTP_HOST: "203.0.113.7", CHRONICLE_FTP_USER: "u123456789.demo" };

describe("parseDeployConfig", () => {
  it("takes the host and the user and defaults the two folders", () => {
    expect(parseDeployConfig(base)).toEqual({ host: "203.0.113.7", user: "u123456789.demo", docroot: "public_html", privateDir: "chronicle-private" });
  });

  it("takes the folders from the environment, nested docroots included", () => {
    const config = parseDeployConfig({ ...base, CHRONICLE_FTP_DOCROOT: "domains/demo.example.com/public_html", CHRONICLE_FTP_PRIVATE: "priv" });
    expect(config.docroot).toBe("domains/demo.example.com/public_html");
    expect(config.privateDir).toBe("priv");
  });

  it("requires the host and the user", () => {
    expect(() => parseDeployConfig({ CHRONICLE_FTP_USER: "u" })).toThrow("CHRONICLE_FTP_HOST");
    expect(() => parseDeployConfig({ CHRONICLE_FTP_HOST: "h" })).toThrow("CHRONICLE_FTP_USER");
  });

  it.each(["ftp://203.0.113.7", "host/path", "host name", 'ho"st', "host;rm", "-oProxy"])("rejects the host %j", (host) => {
    expect(() => parseDeployConfig({ ...base, CHRONICLE_FTP_HOST: host })).toThrow("CHRONICLE_FTP_HOST");
  });

  it.each(["a b", "a,b", "a:b", 'a"b', "a\nb"])("rejects the user %j", (user) => {
    expect(() => parseDeployConfig({ ...base, CHRONICLE_FTP_USER: user })).toThrow("CHRONICLE_FTP_USER");
  });

  it.each(["/public_html", "../x", "a/../b", "a//b", "a b", 'a"b', "./a", "a/"])("rejects the folder %j", (folder) => {
    expect(() => parseDeployConfig({ ...base, CHRONICLE_FTP_DOCROOT: folder })).toThrow("CHRONICLE_FTP_DOCROOT");
    expect(() => parseDeployConfig({ ...base, CHRONICLE_FTP_PRIVATE: folder })).toThrow("CHRONICLE_FTP_PRIVATE");
  });

  it("refuses a private folder inside the docroot, or the same one", () => {
    expect(() => parseDeployConfig({ ...base, CHRONICLE_FTP_PRIVATE: "public_html/private" })).toThrow("separate folders");
    expect(() => parseDeployConfig({ ...base, CHRONICLE_FTP_DOCROOT: "x/y", CHRONICLE_FTP_PRIVATE: "x" })).toThrow("separate folders");
    expect(() => parseDeployConfig({ ...base, CHRONICLE_FTP_PRIVATE: "public_html" })).toThrow("separate folders");
  });
});

describe("parseDeployArgs", () => {
  it("has everything off by default", () => {
    expect(parseDeployArgs([])).toEqual({ skipBuild: false, dryRun: false, connect: false, verbose: false, keepLater: false });
  });

  it("reads the flags", () => {
    expect(parseDeployArgs(["--skip-build", "--dry-run", "--connect", "--verbose", "--keep-later"])).toEqual({
      skipBuild: true, dryRun: true, connect: true, verbose: true, keepLater: true,
    });
    expect(parseDeployArgs(["--delete-later"]).keepLater).toBe(false);
  });

  it("refuses an unknown flag and --connect without --dry-run", () => {
    expect(() => parseDeployArgs(["--force"])).toThrow("Unknown argument");
    expect(() => parseDeployArgs(["--connect"])).toThrow("--dry-run");
  });
});
