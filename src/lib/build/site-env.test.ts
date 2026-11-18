import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SITE_URL, noindexDeployment, parseNoindex, parseSiteUrl, robotsTxt, siteUrl } from "./site-env";

describe("parseSiteUrl", () => {
  it("defaults to the production site when unset or blank", () => {
    expect(parseSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
    expect(parseSiteUrl("")).toBe(DEFAULT_SITE_URL);
    expect(parseSiteUrl("  ")).toBe(DEFAULT_SITE_URL);
  });

  it("accepts an https origin, with an optional port", () => {
    expect(parseSiteUrl("https://demo.example.com")).toBe("https://demo.example.com");
    expect(parseSiteUrl(" https://demo.example.com ")).toBe("https://demo.example.com");
    expect(parseSiteUrl("https://staging-1.example.com:8443")).toBe("https://staging-1.example.com:8443");
  });

  it.each([
    "http://demo.example.com",
    "demo.example.com",
    "//demo.example.com",
    "https://demo.example.com/",
    "https://demo.example.com/gallery",
    "https://demo.example.com?x=1",
    "https://demo.example.com#top",
    "https://user:pass@demo.example.com",
    "https://Demo.Example.com",
    "https://demo.example.com:99999",
    "https://demo.example.com:",
    "https://-demo.example.com",
    "https://demo..example.com",
    "https://demo example.com",
    "ftp://demo.example.com",
  ])("rejects %s", (value) => {
    expect(() => parseSiteUrl(value)).toThrow(/CHRONICLE_SITE_URL/);
  });
});

describe("parseNoindex", () => {
  it("is off when unset or blank", () => {
    expect(parseNoindex(undefined)).toBe(false);
    expect(parseNoindex("")).toBe(false);
    expect(parseNoindex(" ")).toBe(false);
  });

  it("is on for 1 only", () => {
    expect(parseNoindex("1")).toBe(true);
    expect(parseNoindex(" 1 ")).toBe(true);
  });

  it.each(["0", "true", "yes", "TRUE", "on", "11"])("rejects %s", (value) => {
    expect(() => parseNoindex(value)).toThrow(/CHRONICLE_NOINDEX/);
  });
});

describe("robotsTxt", () => {
  it("points to the sitemap of the site, byte for byte as the former static file", () => {
    expect(robotsTxt("https://photos.paulbu.com", false)).toBe(
      "User-agent: *\n\nSitemap: https://photos.paulbu.com/sitemap-index.xml\n",
    );
    expect(robotsTxt("https://demo.example.com", false)).toContain("Sitemap: https://demo.example.com/sitemap-index.xml");
  });

  it("disallows everything, with no sitemap, for a noindex deployment", () => {
    const body = robotsTxt("https://demo.example.com", true);
    expect(body).toBe("User-agent: *\nDisallow: /\n");
    expect(body).not.toContain("Sitemap");
  });
});

describe("siteUrl and noindexDeployment", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  function envDir(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "site-env-"));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return dir;
  }

  it("take the settings from the process environment, and the default otherwise", () => {
    delete process.env["CHRONICLE_SITE_ORIGIN"];
    process.env["CHRONICLE_ENV_DIR"] = envDir({});
    delete process.env["CHRONICLE_SITE_URL"];
    delete process.env["CHRONICLE_NOINDEX"];
    expect(siteUrl()).toBe(DEFAULT_SITE_URL);
    expect(noindexDeployment()).toBe(false);
    process.env["CHRONICLE_SITE_URL"] = "https://demo.example.com";
    process.env["CHRONICLE_NOINDEX"] = "1";
    expect(siteUrl()).toBe("https://demo.example.com");
    expect(noindexDeployment()).toBe(true);
  });

  it("never take them from a .env file: a local build is not the live site", () => {
    delete process.env["CHRONICLE_SITE_URL"];
    delete process.env["CHRONICLE_NOINDEX"];
    process.env["CHRONICLE_ENV_DIR"] = envDir({ ".env": "CHRONICLE_SITE_URL=https://other.example.com\nCHRONICLE_NOINDEX=1\n", ".env.production": "CHRONICLE_NOINDEX=1\n" });
    expect(siteUrl()).toBe(DEFAULT_SITE_URL);
    expect(noindexDeployment()).toBe(false);
  });

  it("refuse the retired CHRONICLE_SITE_ORIGIN, from the environment and from either file", () => {
    delete process.env["CHRONICLE_SITE_URL"];
    for (const name of [".env", ".env.production"]) {
      process.env["CHRONICLE_ENV_DIR"] = envDir({ [name]: "CHRONICLE_SITE_ORIGIN=https://photos.example.com\n" });
      expect(() => siteUrl()).toThrow("CHRONICLE_SITE_ORIGIN is no longer used; keep only CHRONICLE_SITE_URL");
    }
    process.env["CHRONICLE_ENV_DIR"] = envDir({});
    process.env["CHRONICLE_SITE_ORIGIN"] = "";
    expect(() => siteUrl()).toThrow("no longer used");
  });

  it("still reject a bad value", () => {
    delete process.env["CHRONICLE_SITE_ORIGIN"];
    process.env["CHRONICLE_ENV_DIR"] = envDir({});
    process.env["CHRONICLE_NOINDEX"] = "true";
    expect(() => noindexDeployment()).toThrow("CHRONICLE_NOINDEX");
  });
});
