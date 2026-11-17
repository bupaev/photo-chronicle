import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The host must never leave a visible overlay behind when the open it started was overtaken
 * (closed, replaced) while the module was still preparing: modules only report readiness, the
 * host shows them, and only if it is still current.
 */

type Deferred = { promise: Promise<void>; resolve: () => void };

function deferred(): Deferred {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const state = vi.hoisted(() => ({
  gates: new Map<string, { promise: Promise<void> }>(),
  visible: new Set<string>(),
}));

function fakeModule(id: string) {
  return {
    prepare: async (): Promise<boolean> => {
      await state.gates.get(id)?.promise;
      return true;
    },
    show: (): void => {
      state.visible.add(id);
    },
    close: (): void => {
      state.visible.delete(id);
    },
  };
}

vi.mock("./registry", () => ({
  overlays: [
    { id: "palette", load: async () => fakeModule("palette") },
    { id: "settings", load: async () => fakeModule("settings") },
    { id: "shortcuts", load: async () => fakeModule("shortcuts") },
  ],
}));

const attributes = new Map<string, string>();

beforeEach(() => {
  vi.resetModules();
  attributes.clear();
  state.gates.clear();
  state.visible.clear();
  vi.stubGlobal("document", {
    documentElement: {
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => void attributes.set(name, value),
      removeAttribute: (name: string) => void attributes.delete(name),
    },
  });
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    queueMicrotask(callback);
    return 0;
  });
});

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

describe("overlay host", () => {
  it("shows an overlay once it is ready", async () => {
    const host = await import("./host");
    await host.openOverlay("settings");
    expect(host.activeOverlay()).toBe("settings");
    expect(state.visible.has("settings")).toBe(true);
  });

  it("does not show an overlay closed while it was still preparing", async () => {
    const gate = deferred();
    state.gates.set("settings", gate);
    const host = await import("./host");
    const opening = host.openOverlay("settings");
    await flush();
    host.closeOverlay();
    gate.resolve();
    await opening;
    await flush();
    expect(host.activeOverlay()).toBeNull();
    expect(state.visible.size).toBe(0);
  });

  it("does not show an overlay that was closed and reopened while preparing", async () => {
    const gate = deferred();
    state.gates.set("settings", gate);
    const host = await import("./host");
    const first = host.openOverlay("settings");
    await flush();
    host.closeOverlay();
    state.gates.delete("settings");
    const second = host.openOverlay("settings");
    await second;
    gate.resolve();
    await first;
    await flush();
    expect(host.activeOverlay()).toBe("settings");
    expect(state.visible).toEqual(new Set(["settings"]));
  });

  it("shows only the replacement when one overlay is replaced while preparing", async () => {
    const gate = deferred();
    state.gates.set("palette", gate);
    const host = await import("./host");
    const opening = host.openOverlay("palette");
    await flush();
    host.replaceOverlay("shortcuts");
    await flush();
    gate.resolve();
    await opening;
    await flush();
    expect(host.activeOverlay()).toBe("shortcuts");
    expect(state.visible).toEqual(new Set(["shortcuts"]));
  });

  it("ignores a second open while one is open or preparing", async () => {
    const gate = deferred();
    state.gates.set("settings", gate);
    const host = await import("./host");
    const first = host.openOverlay("settings");
    await host.openOverlay("palette");
    gate.resolve();
    await first;
    expect(host.activeOverlay()).toBe("settings");
    expect(state.visible).toEqual(new Set(["settings"]));
  });
});
