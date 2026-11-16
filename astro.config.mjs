// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { chronicleMedia } from "./integrations/chronicle-media.ts";

export default defineConfig({
  output: "static",
  site: "https://photo.paulbu.com",
  integrations: [sitemap(), chronicleMedia()],
});
