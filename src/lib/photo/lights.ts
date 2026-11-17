import type { PreferenceValue } from "@/lib/preferences-config";

/** The states of the photo page's lights-out mode (the `lights` preference). */
type Lights = PreferenceValue<"lights">;

/** `L`: normal, then dim, then off, then normal again. */
export function nextLights(current: Lights): Lights {
  switch (current) {
    case "normal":
      return "dim";
    case "dim":
      return "off";
    case "off":
      return "normal";
  }
}
