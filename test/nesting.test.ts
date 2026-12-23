import { describe, expect, it } from "vitest";
import type { Board } from "../src/core/canvas";
import { collectEntries, enterBoard, searchEntries } from "../src/core/nesting";
import { textNode } from "./helpers";

const file = (id: string, path: string) => ({ ...textNode(id), type: "file", file: path });
const board = (...nodes: Board["nodes"]): Board => ({ nodes, edges: [] });

describe("enterBoard", () => {
  it("adds the current board to the trail", () => {
    expect(enterBoard(["A"], "B", "C")).toEqual(["A", "B"]);
  });

  it("goes back up instead of growing when boards form a cycle", () => {
    expect(enterBoard([], "A", "B")).toEqual(["A"]);
    expect(enterBoard(["A"], "B", "A")).toEqual([]);
    expect(enterBoard(["A", "B"], "C", "B")).toEqual(["A"]);
    expect(enterBoard(["A"], "B", "B")).toEqual(["A"]);
  });
});

describe("collectEntries", () => {
  const boards: Record<string, Board> = {
    "A.canvas": board({ ...textNode("a1"), text: "Alpha" }, file("a2", "B.canvas"), file("a3", "Notes/Plan.md")),
    "B.canvas": board({ ...textNode("b1"), text: "Beta" }, file("b2", "A.canvas"), file("b3", "B.canvas"), file("b4", "C.canvas")),
    "C.canvas": board({ ...textNode("c1"), text: "Gamma" }, file("c2", "Gone.canvas")),
  };
  const loads: string[] = [];
  const collect = () => {
    loads.length = 0;
    return collectEntries("A.canvas", boards["A.canvas"] as Board, {
      board: (path) => {
        loads.push(path);
        return Promise.resolve(boards[path] ?? null);
      },
      note: (path) => Promise.resolve(path === "Notes/Plan.md" ? "Buy coffee beans" : ""),
    });
  };

  it("visits every nested board once, even when they form a cycle", async () => {
    const entries = await collect();
    expect(loads).toEqual(["B.canvas", "C.canvas", "Gone.canvas"]);
    expect(entries.filter((e) => e.text === "Gamma")).toEqual([
      expect.objectContaining({ board: "C.canvas", trail: ["A.canvas", "B.canvas"], focus: ["c1"] }),
    ]);
  });

  it("finds text, notes, links, titles, and edge labels, ignoring case and word order", async () => {
    const rich: Board = {
      nodes: [
        { ...textNode("t"), text: "Hello Big World" },
        { ...textNode("g"), type: "group", label: "Backlog" },
        { ...textNode("l"), type: "link", url: "https://example.com/docs", visualBoardTitle: "Manual" },
        { ...textNode("x"), type: "x-widget" },
      ],
      edges: [{ id: "e", fromNode: "t", toNode: "g", label: "depends on" }],
    };
    const entries = await collectEntries("R.canvas", rich, { board: () => Promise.resolve(null), note: () => Promise.resolve("") });
    const find = (query: string) => searchEntries(entries, query).map((e) => e.focus);
    expect(find("world hello")).toEqual([["t"]]);
    expect(find("BACKLOG")).toEqual([["g"]]);
    expect(find("manual")).toEqual([["l"]]);
    expect(find("example.com")).toEqual([["l"]]);
    expect(find("depends")).toEqual([["t", "g"]]);
    expect(find("missing")).toEqual([]);
    expect(find("  ")).toEqual([]);
    expect(searchEntries(await collect(), "coffee").map((e) => [e.title, e.focus])).toEqual([["Plan", ["a3"]]]);
  });
});
