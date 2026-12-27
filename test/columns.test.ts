import { describe, expect, it } from "vitest";
import type { Board, CanvasNode } from "../src/core/canvas";
import { COLUMN, layoutColumns } from "../src/core/columns";
import { resizeNode, updateNodes, withGroupMembers } from "../src/core/model";
import { textNode } from "./helpers";

const { padding, gap, minHeight } = COLUMN;
const column = (id = "col", x = 0, width = 300): CanvasNode => ({
  id, type: "group", x, y: 0, width, height: 400, label: "To do", visualBoardColumn: true,
});
const card = (id: string, x: number, y: number, height = 50): CanvasNode => ({ ...textNode(id, x, y), height });
const board = (...nodes: CanvasNode[]): Board => ({ nodes, edges: [] });
const get = (b: Board, id: string) => {
  const node = b.nodes.find((n) => n.id === id) as CanvasNode | undefined;
  if (!node) throw new Error(id);
  return node;
};
const order = (b: Board, ...ids: string[]) => ids.sort((a, c) => get(b, a).y - get(b, c).y);

describe("layoutColumns", () => {
  it("stacks members by y, gives them the column width, and fits the column height", () => {
    const b = layoutColumns(board(column(), card("low", 40, 200, 80), card("high", 20, 30)));
    expect(get(b, "high")).toMatchObject({ x: padding, y: padding, width: 300 - 2 * padding, height: 50 });
    expect(get(b, "low")).toMatchObject({ x: padding, y: padding + 50 + gap, height: 80 });
    expect(get(b, "col")).toMatchObject({ x: 0, y: 0, width: 300, height: 2 * padding + 50 + gap + 80 });
  });

  it("is stable: a second pass changes nothing", () => {
    const once = layoutColumns(board(column(), card("a", 40, 200), card("b", 20, 30)));
    expect(layoutColumns(once)).toEqual(once);
  });

  it("keeps the file order, unknown fields, and nodes outside", () => {
    const outside = { ...card("out", 900, 0), xKeep: 1 };
    const b = layoutColumns(board(column(), card("b", 0, 100), outside, card("a", 0, 10)));
    expect(b.nodes.map((n) => n.id)).toEqual(["col", "b", "out", "a"]);
    expect(get(b, "out")).toBe(outside);
    expect(get(b, "col")).toMatchObject({ label: "To do", visualBoardColumn: true });
  });

  it("leaves plain groups and boards without columns untouched", () => {
    const plain = { ...column(), visualBoardColumn: undefined };
    const b = board(plain, card("a", 10, 10));
    expect(layoutColumns(b)).toBe(b);
  });

  it("uses a minimum height when empty", () => {
    expect(get(layoutColumns(board(column())), "col").height).toBe(minHeight);
  });

  it("takes in a card once its centre is inside, and releases it once outside", () => {
    const start = layoutColumns(board(column(), card("a", 10, 10), card("b", 270, 100)));
    expect(get(start, "b").x).toBe(270);
    const inside = layoutColumns(updateNodes(start, ["b"], () => ({ x: 200, y: 60 })));
    expect(get(inside, "b").x).toBe(padding);
    expect(get(inside, "col").height).toBe(2 * padding + 50 + gap + 50);
    const out = layoutColumns(updateNodes(inside, ["b"], () => ({ x: 800 })));
    expect(get(out, "col").height).toBe(minHeight);
    expect(get(out, "b").x).toBe(800);
  });

  it("reorders when a card is dragged past its neighbour", () => {
    const start = layoutColumns(board(column(), card("a", 10, 10), card("b", 10, 80), card("c", 10, 150)));
    expect(order(start, "a", "b", "c")).toEqual(["a", "b", "c"]);
    const moved = layoutColumns(updateNodes(start, ["a"], () => ({ y: get(start, "b").y + 10 })));
    expect(order(moved, "a", "b", "c")).toEqual(["b", "a", "c"]);
  });

  it("leaves a gap for a card still being dragged without moving it", () => {
    const start = layoutColumns(board(column(), card("a", 10, 10), card("b", 10, 80)));
    const dragged = updateNodes(start, ["a"], () => ({ x: 33, y: get(start, "b").y + 10 }));
    const b = layoutColumns(dragged, new Set(["a"]));
    expect(get(b, "a")).toMatchObject({ x: 33, y: get(start, "b").y + 10 });
    expect(get(b, "b").y).toBe(padding);
    expect(get(b, "col").height).toBe(get(start, "col").height);
  });

  it("gives a card to one column only when columns overlap: the top one", () => {
    const b = layoutColumns(board(column("under"), column("over", 100), card("a", 150, 50)));
    expect(get(b, "a").x).toBe(100 + padding);
    expect(get(b, "under").height).toBe(minHeight);
  });

  it("does not stack groups inside a column", () => {
    const group = { ...column("inner"), visualBoardColumn: undefined, x: 20, y: 20, width: 100, height: 100 };
    expect(get(layoutColumns(board(column(), group)), "inner")).toEqual(group);
  });
});

it("moves column members with the column, even ones that stick out", () => {
  const b = board(column(), card("a", 220, 20), card("half", 280, 20));
  expect(withGroupMembers(b, ["col"])).toEqual(new Set(["col", "a"]));
});

describe("resizeNode", () => {
  const start = layoutColumns(board(column(), card("a", 10, 10), card("b", 10, 80)));

  it.each([["e", -200, 0], ["w", 200, 200]] as const)("keeps the cards when a column is narrowed from %s", (handle, dx, x) => {
    const b = layoutColumns(resizeNode(start, "col", handle, dx, 0));
    expect(get(b, "col")).toMatchObject({ x, width: 100, height: get(start, "col").height });
    for (const id of ["a", "b"]) expect(get(b, id)).toMatchObject({ x: x + padding, y: get(start, id).y, width: 100 - 2 * padding });
  });

  it("ignores vertical drags on a column, whose height follows its cards", () => {
    expect(layoutColumns(resizeNode(start, "col", "s", 0, -150))).toEqual(start);
    expect(layoutColumns(resizeNode(start, "col", "n", 0, 150))).toEqual(start);
  });

  it("resizes other cards freely", () => {
    expect(get(resizeNode(board(card("a", 0, 0)), "a", "se", 20, 30), "a")).toMatchObject({ width: 120, height: 80 });
  });
});
