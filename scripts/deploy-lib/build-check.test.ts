import { describe, expect, it } from "vitest";
import { checkBuildMatchesEnv } from "./build-check.ts";
import type { BuildFacts } from "./build-check.ts";

const page = (site: string, noindex: boolean) =>
  `<head>${noindex ? '<meta name="robots" content="noindex, nofollow">' : ""}<link rel="canonical" href="${site}/"></head>`;
const robots = (site: string, noindex: boolean) => (noindex ? "User-agent: *\nDisallow: /\n" : `User-agent: *\n\nSitemap: ${site}/sitemap-index.xml\n`);
const demo: BuildFacts = { siteUrl: "https://demo.example.com", noindex: true, siteOrigin: "https://demo.example.com", robots: robots("https://demo.example.com", true), indexHtml: page("https://demo.example.com", true) };
const real: BuildFacts = { siteUrl: "https://photo.example.com", noindex: false, siteOrigin: "https://photo.example.com", robots: robots("https://photo.example.com", false), indexHtml: page("https://photo.example.com", false) };

describe("checkBuildMatchesEnv", () => {
  it("accepts a demo build and a normal build that match their settings", () => {
    expect(checkBuildMatchesEnv(demo)).toEqual([]);
    expect(checkBuildMatchesEnv(real)).toEqual([]);
  });

  it("refuses an indexable build for a noindex deployment", () => {
    const problems = checkBuildMatchesEnv({ ...demo, robots: robots("https://demo.example.com", false), indexHtml: page("https://demo.example.com", false) });
    expect(problems).toHaveLength(2);
    expect(problems.join(" ")).toContain("robots.txt");
    expect(problems.join(" ")).toContain("no noindex meta");
  });

  it("refuses a noindex build for the real site", () => {
    expect(checkBuildMatchesEnv({ ...real, robots: robots("https://photo.example.com", true), indexHtml: page("https://photo.example.com", true) })).toHaveLength(2);
  });

  it("refuses a build that names another host", () => {
    expect(checkBuildMatchesEnv({ ...demo, indexHtml: page("https://photo.example.com", true) }).join(" ")).toContain("names another site");
    expect(checkBuildMatchesEnv({ ...demo, robots: null }).join(" ")).toContain("robots.txt");
  });

  it("refuses a site URL that differs from the gate's origin, or no origin", () => {
    expect(checkBuildMatchesEnv({ ...demo, siteOrigin: "https://photo.example.com" }).join(" ")).toContain("differ");
    expect(checkBuildMatchesEnv({ ...demo, siteOrigin: undefined }).join(" ")).toContain("CHRONICLE_SITE_ORIGIN is not set");
  });
});
