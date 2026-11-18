import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { assertFullBuildOutDir, assertShareBuildOutDir, currentAudience, fullAudienceHost } from "../src/lib/build/audience.ts";
import { readFileSync } from "node:fs";
import { chronicleIndexPath } from "../src/lib/build/chronicle-paths.ts";
import { assertNoUnlistedSlugs, loadShare, unlistedSlugsOf } from "../src/lib/build/share.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";

/**
 * The guard of the "see everything" modes. `CHRONICLE_AUDIENCE=full` lets `astro dev` show private
 * photos, and lets `pnpm build:full` build the site that is served behind the login gate, but only
 * into a folder that is not the public `dist/` (`assertFullBuildOutDir`). It is checked here against
 * the output folder Astro actually resolved, and again by `lib/build/chronicle.ts` when it loads
 * the data; `pnpm check:leaks` scans what the public build produced. A share build
 * (`CHRONICLE_AUDIENCE=share`, `pnpm share`) is held to `dist-shares/<id>/site` the same way.
 */
export function chronicleAudience(): AstroIntegration {
  return {
    name: "chronicle-audience",
    hooks: {
      // A share build must not carry the address of an unlisted section (a link that outlives the share).
      "astro:build:done": async ({ dir }) => {
        if (currentAudience(false) !== "share") return;
        const index = chronicleIndexSchema.parse(JSON.parse(readFileSync(chronicleIndexPath(), "utf8")));
        await assertNoUnlistedSlugs(fileURLToPath(dir), unlistedSlugsOf(index));
      },
      "astro:config:setup": ({ command, config, logger, updateConfig }) => {
        const dev = command === "dev";
        const audience = currentAudience(dev);
        if (audience === "share") {
          // `astro preview` serves a built folder as it is, with no gate in front: a share (private photos for
          // one guest) is built by `pnpm share` and served by the gate, never by Astro's own servers.
          if (command !== "build") {
            throw new Error(`CHRONICLE_AUDIENCE=share is for \`astro build\` (pnpm share) only, not \`astro ${command}\`: a share is served by the gate.`);
          }
          // The folder Astro will really write to; and the share must be there, unexpired, before anything is built.
          assertShareBuildOutDir(fileURLToPath(config.outDir));
          loadShare(process.env, Math.floor(Date.now() / 1000));
          logger.warn("SHARE BUILD: one shared item with its private photos is included. Deploy behind the gate only, never as the public site.");
          return;
        }
        if (audience !== "full") return;
        if (dev || command === "preview") {
          // Bound to this machine, whatever the command line says, and loud about it.
          updateConfig({ server: { host: fullAudienceHost(config.server.host) } });
          logger.warn("=======================================================================");
          logger.warn("PRIVATE PREVIEW: private and unlisted photos are shown, on 127.0.0.1 only.");
          logger.warn("Never deploy this, never expose this port.");
          logger.warn("=======================================================================");
          return;
        }
        // The folder Astro will really write to, not only what the environment says.
        assertFullBuildOutDir(fileURLToPath(config.outDir));
        logger.warn("FULL BUILD: private and unlisted photos are included. Deploy behind the gate only, never as the public site.");
      },
    },
  };
}
