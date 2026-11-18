import type { APIRoute } from "astro";
import { noindexDeployment, robotsTxt, siteUrl } from "@/lib/build/site-env";

/** robots.txt: the sitemap's address follows `CHRONICLE_SITE_URL`; a `CHRONICLE_NOINDEX` deployment disallows everything. */
export const GET: APIRoute = () =>
  new Response(robotsTxt(siteUrl(), noindexDeployment()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
