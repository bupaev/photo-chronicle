import type { PreferenceValue } from "@/lib/preferences-config";

/** The states of the photo page's lights-out mode (the `lights` preference). */
type Lights = PreferenceValue<"lights">;

/** `L`: normal, then dim, then normal again. */
export function nextLights(current: Lights): Lights {
  return current === "normal" ? "dim" : "normal";
}
