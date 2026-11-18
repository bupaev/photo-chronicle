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
  /** The content of `dist/robots.txt` (null when absent) and `dist/index.html`. */
  robots: string | null;
  indexHtml: string;
};

/** The problems, empty when the build matches its environment. */
export function checkBuildMatchesEnv(facts: BuildFacts): string[] {
  const problems: string[] = [];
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
