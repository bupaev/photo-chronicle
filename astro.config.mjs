// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { chronicleMedia } from "./integrations/chronicle-media.ts";

export default defineConfig({
  output: "static",
  site: "https://photo.paulbu.com",
  // Only links marked `data-astro-prefetch` are prefetched (the previous and next photo).
  prefetch: { prefetchAll: false, defaultStrategy: "hover" },
  integrations: [sitemap(), chronicleMedia()],
});
