import { describe, expect, it } from "vitest";
import {
  addEdge, addNodes, createId, duplicateNodes, removeEdges, removeNodes, updateEdges, updateNodes,
} from "../src/core/model";
import { boardOf, textNode } from "./helpers";

const ab = { id: "ab", fromNode: "a", fromSide: "right", toNode: "b", toSide: "left", xKeep: 1 } as const;
const bc = { id: "bc", fromNode: "b", fromSide: "right", toNode: "c", toSide: "left" } as const;
const linked = () => addEdge(addEdge(boardOf("a", "b", "c"), ab), bc);

describe("nodes", () => {
  it("adds nodes on top without mutating the input", () => {
    const before = boardOf("a");
    const after = addNodes(before, [textNode("b")]);
    expect(after.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(before.nodes).toHaveLength(1);
  });

  it("updates only the given nodes and keeps unknown fields and order", () => {
    const before = { ...boardOf("a", "b"), xTop: true };
    before.nodes[0] = { ...textNode("a"), xField: { deep: 1 } };
    const after = updateNodes(before, ["a"], (n) => ({ x: n.x + 5 }));
    expect(after.nodes).toEqual([{ ...textNode("a", 5), xField: { deep: 1 } }, textNode("b")]);
    expect(after.xTop).toBe(true);
    expect(after.nodes[1]).toBe(before.nodes[1]);
    expect(before.nodes[0]?.x).toBe(0);
  });

  it("removes nodes together with their edges only", () => {
    const after = removeNodes(linked(), ["a"]);
    expect(after.nodes.map((n) => n.id)).toEqual(["b", "c"]);
    expect(after.edges.map((e) => e.id)).toEqual(["bc"]);
  });

  it("duplicates nodes with new ids, an offset, and the edges between them", () => {
    const { board, ids } = duplicateNodes(linked(), ["a", "b"], 20, 30);
    const [a2, b2] = ids;
    expect(new Set([...ids, "a", "b", "c"]).size).toBe(5);
    expect(board.nodes.slice(3)).toEqual([
      { ...textNode("a", 20, 30), id: a2 },
      { ...textNode("b", 20, 30), id: b2 },
    ]);
    expect(board.edges).toHaveLength(3);
    expect(board.edges[2]).toMatchObject({ fromNode: a2, toNode: b2, xKeep: 1 });
    expect(board.edges[2]?.id).not.toBe("ab");
  });
});

describe("edges", () => {
  it("updates and removes edges by id", () => {
    const labelled = updateEdges(linked(), ["ab"], { label: "hi" });
    expect(labelled.edges[0]).toEqual({ ...ab, label: "hi" });
    expect(removeEdges(labelled, ["ab"]).edges.map((e) => e.id)).toEqual(["bc"]);
  });

  it("drops a field that is updated to undefined", () => {
    const board = updateEdges(updateEdges(linked(), ["ab"], { label: "hi" }), ["ab"], { label: undefined });
    expect(board.edges[0]).not.toHaveProperty("label");
  });
});

it("creates 16-digit hex ids like native Canvas", () => {
  expect(createId()).toMatch(/^[0-9a-f]{16}$/);
  expect(createId()).not.toBe(createId());
});
