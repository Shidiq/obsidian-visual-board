import { describe, expect, it } from "vitest";
import {
  boundsOf, dragCamera, edgeCurve, fitCamera, intersects, nearestSide, rectBetween, resizeRect, toWorld, zoomAt,
  type Point,
} from "../src/core/geometry";
import { withGroupMembers } from "../src/core/model";
import { textNode } from "./helpers";

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe("camera", () => {
  it("keeps the world point under the cursor fixed while zooming", () => {
    const cursor = { x: 300, y: 120 };
    const before = { x: 40, y: -10, zoom: 0.8 };
    const after = zoomAt(before, cursor, 1.5);
    expect(after.zoom).toBeCloseTo(1.2);
    expect(toWorld(after, cursor).x).toBeCloseTo(toWorld(before, cursor).x);
    expect(toWorld(after, cursor).y).toBeCloseTo(toWorld(before, cursor).y);
  });

  it("limits zoom without drifting", () => {
    const max = zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 50, y: 50 }, 1000);
    expect(zoomAt(max, { x: 9, y: 9 }, 2)).toEqual(max);
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, 0).zoom).toBeGreaterThan(0);
  });

  it("keeps the world points under one or two fingers in place", () => {
    const camera = { x: 40, y: -10, zoom: 0.5 };
    expect(dragCamera(camera, [{ x: 10, y: 10 }], [{ x: 15, y: 30 }])).toEqual({ x: 45, y: 10, zoom: 0.5 });

    const from: [Point, Point] = [{ x: 100, y: 100 }, { x: 200, y: 100 }];
    const to: [Point, Point] = [{ x: 80, y: 150 }, { x: 280, y: 150 }];
    const pinched = dragCamera(camera, from, to);
    expect(pinched.zoom).toBeCloseTo(1);
    for (const i of [0, 1] as const) {
      expect(toWorld(pinched, to[i]).x).toBeCloseTo(toWorld(camera, from[i]).x);
      expect(toWorld(pinched, to[i]).y).toBeCloseTo(toWorld(camera, from[i]).y);
    }
  });

  it("only pans when two fingers share one spot", () => {
    const spot = { x: 5, y: 5 };
    expect(dragCamera({ x: 0, y: 0, zoom: 1 }, [spot, spot], [spot, { x: 15, y: 5 }])).toEqual({ x: 5, y: 0, zoom: 1 });
  });

  it("fits and centres content, without enlarging small boards", () => {
    const viewport = { width: 1000, height: 500 };
    const wide = fitCamera(rect(-1000, 0, 4000, 100), viewport);
    expect(wide.zoom).toBeLessThan(0.25);
    expect(toWorld(wide, { x: 500, y: 250 })).toEqual({ x: 1000, y: 50 });
    expect(fitCamera(rect(0, 0, 10, 10), viewport).zoom).toBe(1);
  });
});

describe("rectangles", () => {
  it("computes shared bounds", () => {
    expect(boundsOf([rect(0, 0, 10, 10), rect(-5, 20, 5, 5)])).toEqual(rect(-5, 0, 15, 25));
    expect(boundsOf([])).toBeNull();
  });

  it("spans two points in any direction", () => {
    expect(rectBetween({ x: 10, y: 0 }, { x: 0, y: 5 })).toEqual(rect(0, 0, 10, 5));
  });

  it("detects overlap", () => {
    expect(intersects(rect(0, 0, 10, 10), rect(9, 9, 5, 5))).toBe(true);
    expect(intersects(rect(0, 0, 10, 10), rect(11, 0, 5, 5))).toBe(false);
  });

  it("resizes from the dragged side and keeps the opposite side in place", () => {
    const start = rect(0, 0, 200, 100);
    expect(resizeRect(start, "se", 10, 20)).toEqual(rect(0, 0, 210, 120));
    expect(resizeRect(start, "nw", 10, 20)).toEqual(rect(10, 20, 190, 80));
    expect(resizeRect(start, "e", 10, 20)).toEqual(rect(0, 0, 210, 100));
    const tiny = resizeRect(start, "nw", 999, 999);
    expect([tiny.x + tiny.width, tiny.y + tiny.height]).toEqual([200, 100]);
    expect(Math.min(tiny.width, tiny.height)).toBeGreaterThan(0);
  });
});

it("finds the side closest to a point, relative to the card's shape", () => {
  const wide = rect(0, 0, 400, 100);
  expect(nearestSide(wide, { x: 380, y: 50 })).toBe("right");
  expect(nearestSide(wide, { x: 200, y: 10 })).toBe("top");
  expect(nearestSide(wide, { x: 5, y: 60 })).toBe("left");
  expect(nearestSide(wide, { x: 210, y: 95 })).toBe("bottom");
});

describe("edgeCurve", () => {
  const a = rect(0, 0, 100, 100);
  const b = rect(300, 0, 100, 100);

  it("runs between the given sides", () => {
    const curve = edgeCurve(a, "right", b, "left");
    expect([curve.from, curve.to]).toEqual([{ x: 100, y: 50 }, { x: 300, y: 50 }]);
    expect(curve.middle).toEqual({ x: 200, y: 50 });
    expect(curve.path).toMatch(/^M100 50 ?C/);
  });

  it("picks facing sides when they are missing or unknown", () => {
    expect(edgeCurve(a, undefined, b, "x").path).toBe(edgeCurve(a, "right", b, "left").path);
    expect(edgeCurve(a, undefined, rect(0, 300, 100, 100), undefined).from).toEqual({ x: 50, y: 100 });
  });
});

it("moves group members with their group, including nested groups", () => {
  const group = (id: string, x: number, size: number) => ({
    ...textNode(id, x, x), type: "group", width: size, height: size,
  });
  const board = {
    nodes: [group("outer", 0, 500), group("inner", 10, 300), textNode("deep", 20, 20), textNode("half", 450, 450), textNode("out", 900, 900)],
    edges: [],
  };
  expect(withGroupMembers(board, ["outer"])).toEqual(new Set(["outer", "inner", "deep"]));
  expect(withGroupMembers(board, ["deep"])).toEqual(new Set(["deep"]));
});
