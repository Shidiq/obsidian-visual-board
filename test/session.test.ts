import { describe, expect, it } from "vitest";
import { serializeBoard } from "../src/core/canvas";
import { addNodes, updateNodes } from "../src/core/model";
import { BoardSession, conflictPath } from "../src/core/session";
import unknownFields from "./fixtures/unknown-fields.canvas?raw";
import { boardOf, mustParse, textNode } from "./helpers";

const move = (session: BoardSession, id: string, x: number) => {
  session.edit(updateNodes(session.board, [id], () => ({ x })));
};
const xOf = (session: BoardSession) => session.board.nodes[0]?.x;
const onDisk = (...ids: string[]) => serializeBoard(boardOf(...ids));

describe("undo and redo", () => {
  it("walks back and forth through edits", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    move(s, "a", 2);
    s.undo();
    expect(xOf(s)).toBe(1);
    s.undo();
    expect([xOf(s), s.canUndo, s.canRedo]).toEqual([0, false, true]);
    s.redo();
    s.redo();
    expect([xOf(s), s.canUndo, s.canRedo]).toEqual([2, true, false]);
  });

  it("does nothing at either end", () => {
    const s = new BoardSession(boardOf("a"));
    s.undo();
    s.redo();
    expect(s.board).toEqual(boardOf("a"));
  });

  it("drops redo after a new edit", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    s.undo();
    move(s, "a", 9);
    s.redo();
    expect([xOf(s), s.canRedo]).toEqual([9, false]);
  });

  it("ignores edits that change nothing", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 0);
    expect([s.canUndo, s.dirty]).toEqual([false, false]);
  });
});

describe("saving", () => {
  it("writes nothing for a board opened without edits, whatever its formatting", () => {
    const s = new BoardSession(mustParse(unknownFields));
    expect(s.dirty).toBe(false);
    expect(s.beginSave(unknownFields)).toEqual({ kind: "unchanged" });
  });

  it("writes nothing when undo returns to the saved state", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    s.undo();
    expect(s.beginSave(onDisk("a"))).toEqual({ kind: "unchanged" });
  });

  it("returns the text to write, and is clean once disk holds it", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    const save = s.beginSave(onDisk("a"));
    if (save.kind !== "write") throw new Error(save.kind);
    expect(mustParse(save.text)).toEqual(s.board);
    expect(s.dirty).toBe(true);
    expect(s.reconcile(save.text)).toEqual({ kind: "unchanged" });
    expect(s.dirty).toBe(false);
  });

  it("recognises its own write after further edits", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    const save = s.beginSave(onDisk("a"));
    if (save.kind !== "write") throw new Error(save.kind);
    move(s, "a", 2);
    expect(s.reconcile(save.text)).toEqual({ kind: "unchanged" });
    expect([s.dirty, xOf(s)]).toEqual([true, 2]);
  });

  it("stays dirty when a write never reached disk", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    s.beginSave(onDisk("a"));
    expect(s.reconcile(onDisk("a"))).toEqual({ kind: "unchanged" });
    expect(s.dirty).toBe(true);
    expect(s.beginSave(onDisk("a")).kind).toBe("write");
  });

  it("refuses to write over an external change", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    expect(s.beginSave(onDisk("a", "b")).kind).toBe("conflict");
  });
});

describe("external changes", () => {
  it("ignores a rewrite that only changes formatting", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    expect(s.reconcile(JSON.stringify(boardOf("a"), null, 4))).toEqual({ kind: "unchanged" });
    expect(s.dirty).toBe(true);
  });

  it("asks for a reload when there are no local edits", () => {
    const s = new BoardSession(boardOf("a"));
    const r = s.reconcile(onDisk("a", "b"));
    expect(r).toEqual({ kind: "reload", disk: { ok: true, board: boardOf("a", "b") } });
  });

  it("reports a conflict and keeps the local board when there are local edits", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    const r = s.reconcile(onDisk("a", "b"));
    expect(r).toEqual({ kind: "conflict", disk: { ok: true, board: boardOf("a", "b") } });
    expect([xOf(s), s.dirty, s.canUndo]).toEqual([1, true, true]);
  });

  it("accepts an external change identical to the local edits", () => {
    const s = new BoardSession(boardOf("a"));
    s.edit(addNodes(s.board, [textNode("b")]));
    expect(s.reconcile(onDisk("a", "b"))).toEqual({ kind: "unchanged" });
    expect(s.dirty).toBe(false);
  });

  it("treats a reordered node list as a real change", () => {
    const s = new BoardSession(boardOf("a", "b"));
    expect(s.reconcile(onDisk("b", "a")).kind).toBe("reload");
  });

  it.each([[false, "reload"], [true, "conflict"]])(
    "passes on broken JSON, local edits: %s",
    (edited, kind) => {
      const s = new BoardSession(boardOf("a"));
      if (edited) move(s, "a", 1);
      const r = s.reconcile('{"nodes":[');
      expect(r).toMatchObject({ kind, disk: { ok: false } });
      expect(s.board.nodes).toHaveLength(1);
    },
  );

  it("starts clean, without stale undo steps, after loading the disk version", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    s.undo();
    s.load(boardOf("b"));
    expect([s.board, s.dirty, s.canUndo, s.canRedo]).toEqual([boardOf("b"), false, false, false]);
  });
});

describe("renamed files", () => {
  const fileNode = (file: string) => ({ ...textNode("f"), type: "file", file });
  const board = (file: string) => ({ nodes: [fileNode(file), textNode("a")], edges: [] });
  const dirtySession = () => {
    const s = new BoardSession(board("old.md"));
    move(s, "a", 5);
    return s;
  };

  // Obsidian fires "rename" first and rewrites the canvas file about half a second later.
  it("is not a conflict before or after Obsidian updates the file on disk", () => {
    const s = dirtySession();
    s.renamePath("old.md", "new.md");
    expect(s.dirty).toBe(true);
    expect(s.reconcile(serializeBoard(board("old.md")))).toEqual({ kind: "unchanged" });
    expect(s.reconcile(serializeBoard(board("new.md")))).toEqual({ kind: "unchanged" });
    const save = s.beginSave(serializeBoard(board("new.md")));
    expect(save.kind === "write" && mustParse(save.text).nodes[0]?.file).toBe("new.md");
  });

  it("applies to undo steps", () => {
    const s = dirtySession();
    s.renamePath("old.md", "new.md");
    s.undo();
    expect(s.board).toEqual(board("new.md"));
    expect(s.dirty).toBe(false);
  });

  it("follows a chain of renames, and a rename back", () => {
    const s = dirtySession();
    s.renamePath("old.md", "b.md");
    s.renamePath("b.md", "c.md");
    expect(s.reconcile(serializeBoard(board("old.md")))).toEqual({ kind: "unchanged" });
    s.renamePath("c.md", "old.md");
    expect(s.reconcile(serializeBoard(board("old.md")))).toEqual({ kind: "unchanged" });
    expect(s.board.nodes[0]?.file).toBe("old.md");
  });

  it("forgets the old path once the disk no longer uses it", () => {
    const s = new BoardSession(board("old.md"));
    s.renamePath("old.md", "new.md");
    s.reconcile(serializeBoard(board("new.md")));
    const r = s.reconcile(serializeBoard(board("old.md")));
    expect(r).toEqual({ kind: "reload", disk: { ok: true, board: board("old.md") } });
  });
});

it("leaves cards alone that reuse the old name of a file renamed earlier", () => {
  const s = new BoardSession(boardOf("a"));
  s.renamePath("Untitled.md", "Plan.md");
  const outside = { nodes: [textNode("a"), { ...textNode("f"), type: "file", file: "Untitled.md" }], edges: [] };
  expect(s.reconcile(serializeBoard(outside))).toEqual({ kind: "reload", disk: { ok: true, board: outside } });
});

describe("edits that also moved files", () => {
  const card = (file: string) => ({ ...textNode("f"), type: "file", file });
  /** A clip was moved from Unsorted to Boards, then its card was added. */
  const placed = () => {
    const s = new BoardSession(boardOf("a"));
    s.edit(addNodes(s.board, [card("Boards/clip.md")]), [{ path: "Boards/clip.md", target: "Unsorted/clip.md" }]);
    return s;
  };

  it("undo removes the card and asks for the file to go back; redo does the reverse", () => {
    const s = placed();
    expect(s.undo()).toEqual([{ path: "Boards/clip.md", target: "Unsorted/clip.md" }]);
    expect(s.board).toEqual(boardOf("a"));
    s.renamePath("Boards/clip.md", "Unsorted/clip.md");
    expect(s.redo()).toEqual([{ path: "Unsorted/clip.md", target: "Boards/clip.md" }]);
    s.renamePath("Unsorted/clip.md", "Boards/clip.md");
    expect(s.board.nodes[1]?.file).toBe("Boards/clip.md");
    expect(s.undo()).toEqual([{ path: "Boards/clip.md", target: "Unsorted/clip.md" }]);
  });

  it("finds the file under its new name after a later rename", () => {
    const s = placed();
    s.renamePath("Boards/clip.md", "Notes/better.md");
    expect(s.undo()).toEqual([{ path: "Notes/better.md", target: "Unsorted/clip.md" }]);
    s.renamePath("Notes/better.md", "Unsorted/clip 1.md");
    expect(s.redo()).toEqual([{ path: "Unsorted/clip 1.md", target: "Notes/better.md" }]);
  });

  it("reports no moves for ordinary edits and at either end", () => {
    const s = new BoardSession(boardOf("a"));
    move(s, "a", 1);
    expect([s.undo(), s.undo(), s.redo(), s.redo()]).toEqual([[], [], [], []]);
  });
});

it("names conflict copies next to the board, without characters sync targets reject", () => {
  const at = new Date("2026-12-23T06:53:00.123Z");
  expect(conflictPath("Boards/My.board.canvas", at)).toBe(
    "Boards/My.board.conflict-2026-12-23T06-53-00Z.canvas",
  );
});
