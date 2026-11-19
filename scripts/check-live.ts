/**
 * `pnpm check:live`: a polite look at the live site (at most seven requests, one second apart; see
 * `deploy-lib/live-check.ts`). The site is the one `pnpm run deploy` would publish to: CHRONICLE_SITE_URL
 * from `.env.production`. Exit 1 when a check fails.
 */
import { noindexDeployment, siteUrl } from "../src/lib/build/site-env.ts";
import { requireProductionEnv } from "./deploy-lib/production-env.ts";
import { PAUSE_MS, USER_AGENT, privateTargets, publicVideoTarget, renderRows, runLiveCheck } from "./deploy-lib/live-check.ts";
import type { Reply } from "./deploy-lib/live-check.ts";
import { publishPlaces, readIndex } from "./publish-lib/tree.ts";

async function main(): Promise<number> {
  requireProductionEnv();
  const site = siteUrl();
  const index = await readIndex(publishPlaces());
  const targets = privateTargets(index?.photos ?? []);
  if (index === null) console.log('check:live: no local index ("pnpm pipeline"), so the private-path checks are skipped.');
  else if (targets.privatePhotoId === null) console.log("check:live: no private photo in the index, so the private-path checks are skipped.");
  const facts = { siteUrl: site, noindex: noindexDeployment(), ...targets, publicVideoPath: publicVideoTarget(index?.photos ?? []) };

  const fetchReply = async (path: string, headers: Record<string, string> = {}): Promise<Reply> => {
    // No redirects followed and no retries: what the host answers is what is judged.
    const response = await fetch(`${site}${path}`, { redirect: "manual", headers: { "user-agent": USER_AGENT, ...headers }, signal: AbortSignal.timeout(15_000) });
    return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
  };
  const pause = () => new Promise<void>((done) => setTimeout(done, PAUSE_MS));

  console.log(`check:live: ${site}, noindex ${facts.noindex ? "ON" : "off"}`);
  const rows = await runLiveCheck(facts, fetchReply, pause);
  console.log(renderRows(rows));
  const failed = rows.filter((row) => !row.ok).length;
  console.log(failed === 0 ? "\ncheck:live: all checks passed." : `\ncheck:live: ${failed} of ${rows.length} checks failed.`);
  return failed === 0 ? 0 : 1;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  return 1;
});
