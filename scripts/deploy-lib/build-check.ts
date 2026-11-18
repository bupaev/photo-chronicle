/**
 * Before anything is uploaded: the build in `dist/` must be the build the environment asks for. A
 * `dist/` made earlier, without the demo's settings, would otherwise go to a demo server as an
 * indexable site that names the production host (also with `--skip-build`). Pure; `deploy.ts` reads
 * the two files.
 */
import { robotsTxt } from "../../src/lib/build/site-env.ts";

export type BuildFacts = {
  /** `CHRONICLE_SITE_URL`, parsed (the default when unset). */
  siteUrl: string;
  noindex: boolean;
  /** `CHRONICLE_SITE_ORIGIN`, which the gate uses for its Origin check; undefined when unset. */
  siteOrigin: string | undefined;
  /** The content of `dist/robots.txt` (null when absent) and `dist/index.html`. */
  robots: string | null;
  indexHtml: string;
};

/** The problems, empty when the build matches its environment. */
export function checkBuildMatchesEnv(facts: BuildFacts): string[] {
  const problems: string[] = [];
  const origin = facts.siteOrigin?.trim();
  if (origin === undefined || origin === "") {
    problems.push("CHRONICLE_SITE_ORIGIN is not set; the gate needs it, and it must equal CHRONICLE_SITE_URL.");
  } else if (origin !== facts.siteUrl) {
    problems.push(`CHRONICLE_SITE_URL (${facts.siteUrl}) and CHRONICLE_SITE_ORIGIN (${origin}) differ: the gate would refuse every login on the site, and share links would name the other host.`);
  }
  if (facts.robots !== robotsTxt(facts.siteUrl, facts.noindex)) {
    problems.push(`dist/robots.txt is not the one a build with noindex ${facts.noindex ? "ON" : "off"} for ${facts.siteUrl} writes.`);
  }
  const hasNoindexMeta = /<meta\s+name="robots"\s+content="noindex, nofollow"\s*\/?>/.test(facts.indexHtml);
  if (facts.noindex && !hasNoindexMeta) problems.push("dist/index.html has no noindex meta, but CHRONICLE_NOINDEX=1.");
  if (!facts.noindex && hasNoindexMeta) problems.push("dist/index.html has a noindex meta, but CHRONICLE_NOINDEX is not set.");
  const canonical = /<link\s+rel="canonical"\s+href="([^"]*)"/.exec(facts.indexHtml)?.[1];
  if (canonical === undefined) problems.push("dist/index.html has no canonical URL.");
  else if (!canonical.startsWith(`${facts.siteUrl}/`)) problems.push(`dist/index.html names another site (${canonical}) than CHRONICLE_SITE_URL (${facts.siteUrl}).`);
  return problems;
}
