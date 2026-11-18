import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_URL, parseNoindex, parseSiteUrl, robotsTxt } from "./site-env";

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
    expect(robotsTxt("https://photo.paulbu.com", false)).toBe(
      "User-agent: *\n\nSitemap: https://photo.paulbu.com/sitemap-index.xml\n",
    );
    expect(robotsTxt("https://demo.example.com", false)).toContain("Sitemap: https://demo.example.com/sitemap-index.xml");
  });

  it("disallows everything, with no sitemap, for a noindex deployment", () => {
    const body = robotsTxt("https://demo.example.com", true);
    expect(body).toBe("User-agent: *\nDisallow: /\n");
    expect(body).not.toContain("Sitemap");
  });
});
