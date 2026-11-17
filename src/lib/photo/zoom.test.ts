import { describe, expect, it } from "vitest";
import {
  clampPan,
  canZoomTo,
  clampScale,
  distanceBetween,
  maxScale,
  midpoint,
  pinchView,
  scaleAround,
  toggleScale,
  viewTransform,
  wheelScale,
  type Rect,
} from "./zoom";
import { followDistance, swipeAxis, swipeOutcome } from "./swipe";

const center = { x: 500, y: 400 };
const fit = { width: 800, height: 600 };
const area: Rect = { left: 100, top: 100, right: 900, bottom: 700 };

describe("zoom scale", () => {
  it("shows the zoom variant at 100% of its device pixels", () => {
    expect(maxScale(4096, 1, 1000)).toBeCloseTo(4.096);
    expect(maxScale(4096, 2, 1000)).toBeCloseTo(2.048);
    expect(maxScale(4096, 3, 2000)).toBe(1);
    expect(maxScale(0, 1, 1000)).toBe(1);
  });

  it("toggles between fit and the largest scale", () => {
    expect(toggleScale(1, 3)).toBe(3);
    expect(toggleScale(2, 3)).toBe(1);
    expect(toggleScale(1.02, 3)).toBe(3);
  });

  it("clamps to fit and the maximum", () => {
    expect(clampScale(0.5, 4)).toBe(1);
    expect(clampScale(9, 4)).toBe(4);
  });

  it("zooms faster for a trackpad pinch than for a wheel notch", () => {
    expect(wheelScale(1, -100, 0, false)).toBeGreaterThan(1);
    expect(wheelScale(2, 100, 0, false)).toBeLessThan(2);
    expect(wheelScale(1, -5, 0, true)).toBeGreaterThan(wheelScale(1, -5, 0, false));
    expect(wheelScale(1, -3, 1, false)).toBeCloseTo(wheelScale(1, -48, 0, false));
  });
});

describe("zoom availability", () => {
  it("offers zooming in only when there is something to zoom", () => {
    expect(canZoomTo({ scale: 1, x: 0, y: 0 }, 1.5)).toBe(true);
    expect(canZoomTo({ scale: 1, x: 0, y: 0 }, 1.02)).toBe(false);
  });

  it("always allows leaving a zoomed view, even when the limit dropped", () => {
    expect(canZoomTo({ scale: 3, x: 10, y: 0 }, 1)).toBe(true);
    expect(canZoomTo({ scale: 1.02, x: 0, y: 0 }, 1.02)).toBe(true);
  });
});

describe("anchored scaling", () => {
  it("keeps the point under the pointer", () => {
    const point = { x: 700, y: 250 };
    const view = scaleAround({ scale: 1, x: 0, y: 0 }, 3, point, center);
    // The image point under `point` at fit: (200, -150) from the centre, now scaled by 3.
    expect(view.x + center.x + 200 * 3).toBeCloseTo(point.x);
    expect(view.y + center.y - 150 * 3).toBeCloseTo(point.y);
  });

  it("anchors again from an already moved view", () => {
    const start = scaleAround({ scale: 1, x: 0, y: 0 }, 2, { x: 600, y: 300 }, center);
    const point = { x: 520, y: 380 };
    const before = {
      x: (point.x - center.x - start.x) / start.scale,
      y: (point.y - center.y - start.y) / start.scale,
    };
    const next = scaleAround(start, 4, point, center);
    expect((point.x - center.x - next.x) / next.scale).toBeCloseTo(before.x);
    expect((point.y - center.y - next.y) / next.scale).toBeCloseTo(before.y);
  });

  it("zooming at the centre does not move the photo", () => {
    const view = scaleAround({ scale: 1, x: 0, y: 0 }, 2, center, center);
    expect(view.x).toBeCloseTo(0);
    expect(view.y).toBeCloseTo(0);
  });
});

describe("pan bounds", () => {
  it("keeps a larger photo covering the area", () => {
    const far = clampPan({ scale: 3, x: 5000, y: -5000 }, fit, area, center);
    // 2400 x 1800 scaled: it may move by half the excess on each side of centring.
    expect(far.x).toBeCloseTo(100 - 500 + 1200);
    expect(far.y).toBeCloseTo(700 - 400 - 900);
    const left = clampPan({ scale: 3, x: -5000, y: 5000 }, fit, area, center);
    expect(left.x).toBeCloseTo(900 - 500 - 1200);
    expect(left.y).toBeCloseTo(100 - 400 + 900);
  });

  it("leaves a view inside the bounds alone", () => {
    expect(clampPan({ scale: 3, x: 10, y: -20 }, fit, area, center)).toEqual({
      scale: 3,
      x: 10,
      y: -20,
    });
  });

  it("keeps the unmoved position in an axis where the photo is smaller than the area", () => {
    // 1.2 x: 960 wide (larger than 800), 720 tall (larger than 600) -> both pan; use a short one.
    const short = clampPan(
      { scale: 1.1, x: 300, y: 300 },
      { width: 800, height: 300 },
      area,
      center,
    );
    expect(short.y).toBe(0);
    expect(short.x).toBeCloseTo(100 - 500 + 440);
  });
});

describe("pinch", () => {
  it("scales by the ratio of distances and follows the midpoint", () => {
    const start = { scale: 1, x: 0, y: 0 };
    const mid = { x: 600, y: 400 };
    const view = pinchView(start, mid, 100, mid, 250, center, 6);
    expect(view.scale).toBeCloseTo(2.5);
    // The image point under the midpoint stays under it.
    expect(mid.x - center.x - view.x).toBeCloseTo((mid.x - center.x) * 2.5);
  });

  it("pans with the midpoint and respects the maximum", () => {
    const start = { scale: 2, x: 0, y: 0 };
    const view = pinchView(
      start,
      { x: 500, y: 400 },
      100,
      { x: 540, y: 420 },
      1000,
      center,
      4,
    );
    expect(view.scale).toBe(4);
    expect(view.x).toBeCloseTo(40);
    expect(view.y).toBeCloseTo(20);
  });

  it("measures fingers", () => {
    expect(distanceBetween({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(midpoint({ x: 0, y: 0 }, { x: 4, y: 2 })).toEqual({ x: 2, y: 1 });
  });
});

describe("transform", () => {
  it("is empty at fit", () => {
    expect(viewTransform({ scale: 1, x: 0, y: 0 })).toBe("");
    expect(viewTransform({ scale: 2, x: 10, y: -5 })).toBe(
      "translate(10.00px, -5.00px) scale(2.0000)",
    );
  });
});

describe("swipe", () => {
  it("decides the axis after a short move", () => {
    expect(swipeAxis(3, 2)).toBeNull();
    expect(swipeAxis(20, 5)).toBe("x");
    expect(swipeAxis(5, 20)).toBe("y");
    expect(swipeAxis(14, 12)).toBe("y");
  });

  it("goes through on distance or on a flick, otherwise springs back", () => {
    expect(swipeOutcome(-120, 0.1, 400, true, true)).toBe("next");
    expect(swipeOutcome(120, 0.1, 400, true, true)).toBe("previous");
    expect(swipeOutcome(-60, 0.1, 400, true, true)).toBe("cancel");
    expect(swipeOutcome(-60, -0.8, 400, true, true)).toBe("next");
    expect(swipeOutcome(-10, -2, 400, true, true)).toBe("cancel");
  });

  it("does not go where there is no photo", () => {
    expect(swipeOutcome(-300, 1, 400, true, false)).toBe("cancel");
    expect(swipeOutcome(300, 1, 400, false, true)).toBe("cancel");
  });

  it("resists at the ends", () => {
    expect(followDistance(-100, true, true)).toBe(-100);
    expect(followDistance(-100, true, false)).toBe(-25);
    expect(followDistance(100, false, true)).toBe(25);
  });
});
