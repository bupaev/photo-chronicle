import { describe, expect, it } from "vitest";
import { HERO_NAME, viewTransitionScript } from "./view-transition-script";

type Listener = (event: unknown) => void;

/** A page with the given path and the thumbnails (by photo id) it shows; runs the script on it. */
function run(options: {
  path: string;
  thumbnails?: { id: string; visible: boolean }[];
  supported?: boolean;
  reduced?: boolean;
  activationFrom?: string;
}) {
  const listeners = new Map<string, Listener>();
  const named: string[] = [];
  const styled = (label: string) => ({
    set viewTransitionName(value: string) {
      named.push(value === "" ? `-${label}` : `${label}`);
    },
  });
  const anchors = (options.thumbnails ?? []).map((thumb) => ({
    getAttribute: () => `/photo/${thumb.id}/`,
    querySelector: () => ({
      style: styled(`thumb:${thumb.id}`),
      getBoundingClientRect: () =>
        thumb.visible
          ? { width: 100, height: 100, top: 10, left: 10, right: 110, bottom: 110 }
          : { width: 100, height: 100, top: 5000, left: 10, right: 110, bottom: 5100 },
    }),
  }));
  const document = {
    querySelectorAll: () => anchors,
    querySelector: () => ({ style: styled("figure") }),
  };
  const window: Record<string, unknown> = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    navigation: options.activationFrom
      ? { activation: { from: { url: `https://x.test${options.activationFrom}` } } }
      : undefined,
  };
  if (options.supported !== false) {
    window["PageSwapEvent"] = class {};
    window["PageRevealEvent"] = class {};
  }
  new Function(
    "window",
    "document",
    "location",
    "matchMedia",
    "innerWidth",
    "innerHeight",
    "PageSwapEvent",
    "PageRevealEvent",
    viewTransitionScript().replace(
      /\b"PageSwapEvent" in window/,
      `"PageSwapEvent" in window`,
    ),
  )(
    window,
    document,
    { pathname: options.path, href: `https://x.test${options.path}` },
    () => ({ matches: options.reduced === true }),
    1000,
    800,
    undefined,
    undefined,
  );
  return { listeners, named };
}

function transition() {
  const rejected = { caught: 0 };
  const promise = () => ({
    catch: () => {
      rejected.caught++;
    },
    then: (resolve: () => void) => resolve(),
  });
  return {
    value: { ready: promise(), finished: promise(), updateCallbackDone: promise() },
    rejected,
  };
}

describe("thumbnail to photo morph script", () => {
  it("names only the opened thumbnail when leaving a grid page", () => {
    const { listeners, named } = run({
      path: "/",
      thumbnails: [
        { id: "p1", visible: true },
        { id: "p2", visible: true },
      ],
    });
    const t = transition();
    listeners.get("pageswap")?.({
      viewTransition: t.value,
      activation: { entry: { url: "https://x.test/photo/p2/?in=album:a" } },
    });
    expect(named).toEqual(["thumb:p2"]);
    expect(t.rejected.caught).toBe(3);
  });

  it("does not name a thumbnail that is out of view", () => {
    const { listeners, named } = run({
      path: "/",
      thumbnails: [{ id: "p2", visible: false }],
    });
    listeners.get("pageswap")?.({
      viewTransition: transition().value,
      activation: { entry: { url: "https://x.test/photo/p2/" } },
    });
    expect(named).toEqual([]);
  });

  it("names the main image when the photo page is revealed from a grid", () => {
    const { listeners, named } = run({ path: "/photo/p2/", activationFrom: "/album/a/" });
    listeners.get("pagereveal")?.({ viewTransition: transition().value });
    // Named, then unnamed once the transition has finished.
    expect(named).toEqual(["figure", "-figure"]);
  });

  it("knows every page with a grid of photos", () => {
    for (const from of ["/", "/album/a/", "/story/a/", "/tag/a/", "/search/?q=a"]) {
      const { listeners, named } = run({ path: "/photo/p2/", activationFrom: from });
      listeners.get("pagereveal")?.({ viewTransition: transition().value });
      expect(named, from).toEqual(["figure", "-figure"]);
    }
  });

  it("names the thumbnail when coming back from the photo page", () => {
    const { listeners, named } = run({
      path: "/",
      activationFrom: "/photo/p2/?in=album:a",
      thumbnails: [{ id: "p2", visible: true }],
    });
    listeners.get("pagereveal")?.({ viewTransition: transition().value });
    expect(named).toEqual(["thumb:p2", "-thumb:p2"]);
  });

  it("names the photo when leaving the photo page for a grid", () => {
    const { listeners, named } = run({ path: "/photo/p2/" });
    listeners.get("pageswap")?.({
      viewTransition: transition().value,
      activation: { entry: { url: "https://x.test/search/?q=a" } },
    });
    expect(named).toEqual(["figure"]);
  });

  it("morphs nothing between photos, but still consumes the rejections", () => {
    const { listeners, named } = run({ path: "/photo/p1/", thumbnails: [] });
    const t = transition();
    listeners.get("pageswap")?.({
      viewTransition: t.value,
      activation: { entry: { url: "https://x.test/photo/p2/" } },
    });
    expect(named).toEqual([]);
    expect(t.rejected.caught).toBe(3);
  });

  it("cancels only the unhandled rejection of an abandoned transition", () => {
    const { listeners } = run({ path: "/" });
    const event = (reason: unknown) => {
      const state = { prevented: false };
      listeners.get("unhandledrejection")?.({
        reason,
        preventDefault: () => {
          state.prevented = true;
        },
      });
      return state.prevented;
    };
    expect(
      event({
        name: "InvalidStateError",
        message: "Transition was aborted because of invalid state. Page already revealed",
      }),
    ).toBe(true);
    expect(event({ name: "InvalidStateError", message: "Something else" })).toBe(false);
    expect(event(new Error("boom"))).toBe(false);
    expect(event(undefined)).toBe(false);
  });

  it("does nothing without support or with reduced motion", () => {
    expect(run({ path: "/", supported: false }).listeners.size).toBe(0);
    expect(run({ path: "/", reduced: true }).listeners.size).toBe(0);
  });

  it("uses one fixed name", () => {
    expect(viewTransitionScript()).toContain(`"name":"${HERO_NAME}"`);
  });
});
