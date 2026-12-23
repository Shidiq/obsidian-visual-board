import { describe, expect, it } from "vitest";
import type { Board, CanvasNode } from "../src/core/canvas";
import { COLUMN, layoutColumns } from "../src/core/columns";
import { scrollIntoView, toWorld } from "../src/core/geometry";
import { describeNode, nearestCard, nextCard, nudge } from "../src/core/keyboard";
import { textNode } from "./helpers";

const board = (...nodes: CanvasNode[]): Board => ({ nodes, edges: [] });
const get = (b: Board, id: string) => b.nodes.find((n) => n.id === id) as CanvasNode;
const order = (b: Board, ...ids: string[]) => ids.sort((a, c) => get(b, a).y - get(b, c).y).join("");
const column: CanvasNode = {
  id: "col", type: "group", x: 0, y: 0, width: 300, height: 400, label: "To do", visualBoardColumn: true,
};

describe("moving between cards", () => {
  const b = board(textNode("c", 0, 200), textNode("b", 300, 0), textNode("a", 0, 0));

  it("follows reading order and stops at both ends", () => {
    expect(nextCard(b, "a", false)).toBe("b");
    expect(nextCard(b, "b", false)).toBe("c");
    expect(nextCard(b, "c", false)).toBeNull();
    expect(nextCard(b, "c", true)).toBe("b");
    expect(nextCard(b, "a", true)).toBeNull();
  });

  it("starts at the card nearest to a point", () => {
    expect(nearestCard(b, { x: 310, y: 40 })).toBe("b");
    expect(nearestCard(board(), { x: 0, y: 0 })).toBeNull();
  });
});

describe("nudge", () => {
  it("moves free cards by the distance", () => {
    const b = nudge(board(textNode("a"), textNode("b")), new Set(["a"]), 10, -50);
    expect([get(b, "a").x, get(b, "a").y, get(b, "b").x]).toEqual([10, -50, 0]);
  });

  it("moves a group with its members", () => {
    const group = { ...textNode("g"), type: "group", width: 500, height: 500 };
    expect(get(nudge(board(group, textNode("a", 50, 50)), new Set(["g"]), 10, 0), "a").x).toBe(60);
  });

  it("trades places inside a column, whatever the heights", () => {
    const start = layoutColumns(board(column, textNode("a", 20, 10), { ...textNode("b", 20, 80), height: 300 }, textNode("c", 20, 500)));
    const full = layoutColumns({ ...start, nodes: start.nodes.map((n) => (n.id === "c" ? { ...n, y: 330 } : n)) });
    expect(order(full, "a", "b", "c")).toBe("abc");
    const down = nudge(full, new Set(["a"]), 0, 10);
    expect(order(down, "a", "b", "c")).toBe("bac");
    expect(order(nudge(down, new Set(["a"]), 0, -10), "a", "b", "c")).toBe("abc");
    expect(nudge(full, new Set(["a"]), 0, -10)).toEqual(full);
  });

  it("takes a card out of its column sideways", () => {
    const start = layoutColumns(board(column, textNode("a", 20, 10)));
    const right = nudge(start, new Set(["a"]), 10, 0);
    expect(get(right, "a").x).toBeGreaterThanOrEqual(300);
    expect(get(right, "col").height).toBe(COLUMN.minHeight);
    const left = get(nudge(start, new Set(["a"]), -10, 0), "a");
    expect(left.x + left.width).toBeLessThanOrEqual(0);
  });
});

it("scrolls just enough to show a card", () => {
  const viewport = { width: 500, height: 400 };
  const camera = { x: 0, y: 0, zoom: 1 };
  expect(scrollIntoView(camera, textNode("a", 100, 100), viewport)).toEqual(camera);
  const right = scrollIntoView(camera, textNode("a", 900, 100), viewport);
  expect(right.y).toBe(0);
  expect(toWorld(right, { x: 500, y: 0 }).x).toBeGreaterThanOrEqual(1000);
  expect(toWorld(scrollIntoView(camera, textNode("a", 0, -300), viewport), { x: 0, y: 0 }).y).toBeLessThanOrEqual(-300);
});

it("describes cards for screen readers", () => {
  expect(describeNode({ ...textNode("a"), text: "# Plan\n- [ ] **buy** milk" })).toBe("Text card: Plan buy milk");
  expect(describeNode({ ...textNode("a"), text: " " })).toBe("Text card: empty");
  expect(describeNode(column)).toBe("Column: To do");
  expect(describeNode({ ...textNode("a"), type: "file", file: "Notes/Idea.md" })).toBe("Note: Idea");
  expect(describeNode({ ...textNode("a"), type: "file", file: "B/Trip.canvas" })).toBe("Board: Trip");
  expect(describeNode({ ...textNode("a"), type: "file", file: "a/pic.png" })).toBe("File: pic.png");
  expect(describeNode({ ...textNode("a"), type: "link", url: "https://example.com/x" })).toBe("Link: example.com");
  expect(describeNode({ ...textNode("a"), type: "x-widget" })).toBe("Unsupported card");
});
