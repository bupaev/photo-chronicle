import type { APIRoute, GetStaticPaths } from "astro";
import { getUnlistedSections } from "@/lib/build/chronicle";
import { albumDownloads, storyDownloads, type DownloadFile } from "@/lib/download/file";

type Props = { file: DownloadFile };

/**
 * The files "Download all" archives on the page of an unlisted section (`/u/<slug>/`): the section's own
 * photos in the page's order. The file is named by the slug like everything else of the section, and
 * the leak scan treats it as part of that section (`sectionOf` in scripts/leaks.ts).
 */
export const getStaticPaths = (async () => {
  const sections = await getUnlistedSections();
  return sections.map((section) => ({
    params: { slug: section.slug },
    props: {
      file:
        section.kind === "album"
          ? albumDownloads(section.collection, section.photos)
          : storyDownloads(section.collection, section.photos),
    },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Props> = ({ props }) =>
  new Response(JSON.stringify(props.file), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
