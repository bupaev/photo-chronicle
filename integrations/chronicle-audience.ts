import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { assertFullBuildOutDir, currentAudience, fullAudienceHost } from "../src/lib/build/audience.ts";

/**
 * The guard of the "see everything" modes. `CHRONICLE_AUDIENCE=full` lets `astro dev` show private
 * photos, and lets `pnpm build:full` build the site that is served behind the login gate, but only
 * into a folder that is not the public `dist/` (`assertFullBuildOutDir`). It is checked here against
 * the output folder Astro actually resolved, and again by `lib/build/chronicle.ts` when it loads
 * the data; `pnpm check:leaks` scans what the public build produced.
 */
export function chronicleAudience(): AstroIntegration {
  return {
    name: "chronicle-audience",
    hooks: {
      "astro:config:setup": ({ command, config, logger, updateConfig }) => {
        const dev = command === "dev";
        const audience = currentAudience(dev);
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
