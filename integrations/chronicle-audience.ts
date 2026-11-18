import type { AstroIntegration } from "astro";
import { currentAudience } from "../src/lib/build/audience.ts";

/**
 * The guard of the local "see everything" mode. `CHRONICLE_AUDIENCE=full` lets `astro dev` show
 * private photos; a build refuses to start with any value but `public` (a full build belongs
 * behind the login gate of a later phase). `lib/build/chronicle.ts` checks again when it loads
 * the data, and `pnpm check:leaks` scans what a build produced.
 */
export function chronicleAudience(): AstroIntegration {
  return {
    name: "chronicle-audience",
    hooks: {
      "astro:config:setup": ({ command, logger }) => {
        const audience = currentAudience(command === "dev");
        if (audience === "full") {
          logger.warn("PRIVATE PREVIEW: private and unlisted photos are shown. Never deploy this.");
        }
      },
    },
  };
}
