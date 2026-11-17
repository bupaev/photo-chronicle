import type { APIRoute } from "astro";
import { getPhotos } from "@/lib/build/chronicle";
import { toMapRecord } from "@/lib/build/map-record";
import type { MapRecord } from "@/lib/map/records";

/** Photos with coordinates, newest first, for the map page. */
export const GET: APIRoute = async () => {
  const records = (await getPhotos()).flatMap((photo): MapRecord[] => {
    const record = toMapRecord(photo);
    return record ? [record] : [];
  });
  return new Response(JSON.stringify(records), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
};
