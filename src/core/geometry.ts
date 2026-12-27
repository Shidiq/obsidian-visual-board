export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export type Rect = Point & Size;

/** screen = world * zoom + (x, y) */
export interface Camera extends Point {
  zoom: number;
}

export type Side = "top" | "right" | "bottom" | "left";
export const HANDLES = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export type Handle = (typeof HANDLES)[number];

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4;
const FIT_PADDING = 40;
const MIN_NODE_SIZE = 40;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const toWorld = (camera: Camera, point: Point): Point => ({
  x: (point.x - camera.x) / camera.zoom,
  y: (point.y - camera.y) / camera.zoom,
});

export function zoomAt(camera: Camera, point: Point, factor: number): Camera {
  const zoom = clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const scale = zoom / camera.zoom;
  return {
    x: point.x - (point.x - camera.x) * scale,
    y: point.y - (point.y - camera.y) * scale,
    zoom,
  };
}

/** Follows one or two fingers. Both lists hold the same fingers, before and after the move. */
export function dragCamera(camera: Camera, from: [Point, Point?], to: [Point, Point?]): Camera {
  const [a, b = a] = from;
  const [c, d = c] = to;
  const before = Math.hypot(b.x - a.x, b.y - a.y);
  const after = Math.hypot(d.x - c.x, d.y - c.y);
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // Fingers in one spot have no distance to compare, so they only pan.
  const zoomed = zoomAt(camera, middle, before > 0 && after > 0 ? after / before : 1);
  return { ...zoomed, x: zoomed.x + (c.x + d.x) / 2 - middle.x, y: zoomed.y + (c.y + d.y) / 2 - middle.y };
}

export function fitCamera(bounds: Rect, viewport: Size): Camera {
  const zoom = clamp(
    Math.min(
      (viewport.width - 2 * FIT_PADDING) / bounds.width,
      (viewport.height - 2 * FIT_PADDING) / bounds.height,
    ),
    MIN_ZOOM,
    1,
  );
  return {
    x: viewport.width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: viewport.height / 2 - (bounds.y + bounds.height / 2) * zoom,
    zoom,
  };
}

/** Pans as little as possible to show a rectangle. */
export function scrollIntoView(camera: Camera, rect: Rect, viewport: Size): Camera {
  const shift = (start: number, size: number, available: number) => {
    const end = start + size;
    if (start < FIT_PADDING) return FIT_PADDING - start;
    // Never push the start out of view, even when the card is larger than the viewport.
    return end > available - FIT_PADDING ? -Math.min(end - available + FIT_PADDING, start - FIT_PADDING) : 0;
  };
  const { x, y, zoom } = camera;
  return {
    x: x + shift(x + rect.x * zoom, rect.width * zoom, viewport.width),
    y: y + shift(y + rect.y * zoom, rect.height * zoom, viewport.height),
    zoom,
  };
}

export function boundsOf(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

export const rectBetween = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

export const intersects = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

export const contains = (outer: Rect, inner: Rect): boolean =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height;

export function resizeRect(rect: Rect, handle: Handle, dx: number, dy: number): Rect {
  const horizontal = handle.includes("e") ? dx : handle.includes("w") ? -dx : 0;
  const vertical = handle.includes("s") ? dy : handle.includes("n") ? -dy : 0;
  const width = Math.max(Math.min(MIN_NODE_SIZE, rect.width), rect.width + horizontal);
  const height = Math.max(Math.min(MIN_NODE_SIZE, rect.height), rect.height + vertical);
  return {
    x: handle.includes("w") ? rect.x + rect.width - width : rect.x,
    y: handle.includes("n") ? rect.y + rect.height - height : rect.y,
    width,
    height,
  };
}

const DIRECTIONS: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

const isSide = (value: unknown): value is Side => typeof value === "string" && Object.hasOwn(DIRECTIONS, value);

export const center = (rect: Rect): Point => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

function facingSide(from: Rect, to: Rect): Side {
  const dx = center(to).x - center(from).x;
  const dy = center(to).y - center(from).y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "bottom" : "top";
}

export function nearestSide(rect: Rect, point: Point): Side {
  const dx = (point.x - center(rect).x) / rect.width;
  const dy = (point.y - center(rect).y) / rect.height;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "bottom" : "top";
}

function anchor(rect: Rect, side: Side): Point {
  const { x, y } = center(rect);
  return {
    x: x + (DIRECTIONS[side].x * rect.width) / 2,
    y: y + (DIRECTIONS[side].y * rect.height) / 2,
  };
}

export interface EdgeCurve {
  path: string;
  from: Point;
  to: Point;
  middle: Point;
}

/** Sides come straight from the file, so missing and unknown values are expected. */
export function edgeCurve(fromRect: Rect, fromSide: unknown, toRect: Rect, toSide: unknown): EdgeCurve {
  const startSide = isSide(fromSide) ? fromSide : facingSide(fromRect, toRect);
  const endSide = isSide(toSide) ? toSide : facingSide(toRect, fromRect);
  const from = anchor(fromRect, startSide);
  const to = anchor(toRect, endSide);
  const reach = clamp(Math.hypot(to.x - from.x, to.y - from.y) / 2, 30, 200);
  const c1 = { x: from.x + DIRECTIONS[startSide].x * reach, y: from.y + DIRECTIONS[startSide].y * reach };
  const c2 = { x: to.x + DIRECTIONS[endSide].x * reach, y: to.y + DIRECTIONS[endSide].y * reach };
  return {
    path: `M${from.x} ${from.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${to.x} ${to.y}`,
    from,
    to,
    middle: {
      x: (from.x + 3 * c1.x + 3 * c2.x + to.x) / 8,
      y: (from.y + 3 * c1.y + 3 * c2.y + to.y) / 8,
    },
  };
}
