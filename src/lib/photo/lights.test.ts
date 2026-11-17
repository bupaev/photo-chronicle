import { describe, expect, it } from "vitest";
import { preferenceDefinitions } from "@/lib/preferences-config";
import { nextLights } from "./lights";

describe("lights", () => {
  it("cycles normal, dim, off and back", () => {
    expect(nextLights("normal")).toBe("dim");
    expect(nextLights("dim")).toBe("off");
    expect(nextLights("off")).toBe("normal");
  });

  it("is a preference that starts normal", () => {
    expect(preferenceDefinitions.lights.fallback).toBe("normal");
    expect(preferenceDefinitions.lights.attribute).toBe("data-lights");
    expect(preferenceDefinitions.lights.values).toEqual(["normal", "dim", "off"]);
  });
});
