import { describe, expect, it } from "vitest";
import { serializeBoard, type ParseResult } from "../src/core/canvas";
import { updateNodes } from "../src/core/model";
import { BoardSync } from "../src/core/sync";
import { boardOf, mustParse } from "./helpers";

const original = JSON.stringify(boardOf("a"));
const external = serializeBoard(boardOf("a", "b"));

function setup(disk = original) {
  const log = {
    disk,
    writes: 0,
    snapshots: [] as string[],
    copies: [] as string[],
    shown: [] as ParseResult[],
    notices: [] as string[],
  };
  const fail = { process: false, copy: false, snapshot: false };
  const hooks = { duringCopy: () => {} };
  const check = (broken: boolean) => (broken ? Promise.reject(new Error("disk failure")) : Promise.resolve());
  const sync = new BoardSync(
    {
      read: () => Promise.resolve(log.disk),
      process: async (update) => {
        await check(fail.process);
        const next = update(log.disk);
        if (next !== log.disk) log.writes++;
        log.disk = next;
      },
      saveConflictCopy: async (text) => {
        await check(fail.copy);
        log.copies.push(text);
        hooks.duringCopy();
        return "copy.canvas";
      },
      saveSnapshot: async (text) => {
        await check(fail.snapshot);
        log.snapshots.push(text);
      },
    },
    { show: (result) => log.shown.push(result), notify: (message) => log.notices.push(message) },
  );
  const move = (x: number) => {
    if (!sync.session) throw new Error("no session");
    sync.session.edit(updateNodes(sync.session.board, ["a"], () => ({ x })));
  };
  const xOf = (text: string | undefined) => mustParse(text ?? "[]").nodes[0]?.x;
  return { sync, log, fail, hooks, move, xOf };
}

describe("opening", () => {
  it("touches nothing on disk when closed without edits", async () => {
    const { sync, log } = setup();
    await sync.open();
    await sync.save();
    await sync.close();
    expect(log).toMatchObject({ disk: original, writes: 0, snapshots: [], copies: [], notices: [] });
  });

  it("shows broken JSON as an error and never writes over it", async () => {
    const { sync, log } = setup('{"nodes":[');
    await sync.open();
    await sync.save();
    await sync.close();
    expect(log.shown).toMatchObject([{ ok: false }]);
    expect(sync.session).toBeNull();
    expect(log).toMatchObject({ disk: '{"nodes":[', writes: 0, copies: [] });
  });

  it("recovers when a broken file is fixed from outside", async () => {
    const { sync, log } = setup("oops");
    await sync.open();
    log.disk = external;
    await sync.externalChange();
    expect(sync.session?.board).toEqual(boardOf("a", "b"));
  });
});

describe("saving", () => {
  it("snapshots the untouched file before the first write only", async () => {
    const { sync, log, move, xOf } = setup();
    await sync.open();
    move(1);
    await sync.save();
    move(2);
    await sync.save();
    expect(log.snapshots).toEqual([original]);
    expect([log.writes, xOf(log.disk), sync.session?.dirty]).toEqual([2, 2, false]);
  });

  it("flushes pending edits on close", async () => {
    const { sync, log, move, xOf } = setup();
    await sync.open();
    move(7);
    await sync.close();
    expect([xOf(log.disk), log.copies]).toEqual([7, []]);
  });

  it("still saves when the snapshot fails, and says so", async () => {
    const { sync, log, fail, move, xOf } = setup();
    fail.snapshot = true;
    await sync.open();
    move(1);
    await sync.save();
    expect(xOf(log.disk)).toBe(1);
    expect(log.notices).toHaveLength(1);
  });

  it("keeps edits after a failed write, and saves them next time", async () => {
    const { sync, log, fail, move, xOf } = setup();
    await sync.open();
    move(1);
    fail.process = true;
    await sync.save();
    expect([sync.session?.dirty, log.notices.length]).toEqual([true, 1]);
    fail.process = false;
    await sync.save();
    expect(xOf(log.disk)).toBe(1);
  });

  it("rescues edits into a copy when the last write fails, for example after deletion", async () => {
    const { sync, log, fail, move, xOf } = setup();
    await sync.open();
    move(1);
    fail.process = true;
    await sync.close();
    expect(log.copies.map(xOf)).toEqual([1]);
  });
});

describe("external changes", () => {
  it("reloads when there are no local edits", async () => {
    const { sync, log } = setup();
    await sync.open();
    log.disk = external;
    await sync.externalChange();
    expect(sync.session?.board).toEqual(boardOf("a", "b"));
    expect(log).toMatchObject({ disk: external, copies: [], writes: 0 });
  });

  it.each(["externalChange", "save", "close"] as const)(
    "keeps both versions when %s finds a conflict",
    async (step) => {
      const { sync, log, move, xOf } = setup();
      await sync.open();
      move(1);
      log.disk = external;
      await sync[step]();
      expect(log.disk).toBe(external);
      expect(log.copies.map(xOf)).toEqual([1]);
      expect(sync.session?.board).toEqual(boardOf("a", "b"));
      expect(log.notices).toEqual([expect.stringContaining("copy.canvas")]);
    },
  );

  it("keeps the local board when the conflict copy cannot be saved", async () => {
    const { sync, log, fail, move } = setup();
    await sync.open();
    move(1);
    log.disk = external;
    fail.copy = true;
    await sync.externalChange();
    expect(sync.session?.board.nodes[0]?.x).toBe(1);
    expect(log.disk).toBe(external);
    expect(log.notices).toHaveLength(1);
  });

  it("does not lose edits made while the conflict copy is being saved", async () => {
    const { sync, log, hooks, move, xOf } = setup();
    await sync.open();
    move(1);
    log.disk = external;
    hooks.duringCopy = () => {
      hooks.duringCopy = () => {};
      move(2);
    };
    await sync.externalChange();
    expect(log.copies.map(xOf)).toEqual([1, 2]);
  });

  it("keeps local edits in a copy when the file turns into broken JSON", async () => {
    const { sync, log, move, xOf } = setup();
    await sync.open();
    move(1);
    log.disk = "{";
    await sync.externalChange();
    expect(log.copies.map(xOf)).toEqual([1]);
    expect(log.shown.at(-1)).toMatchObject({ ok: false });
    expect(log.disk).toBe("{");
  });
});

describe("restoring a snapshot", () => {
  it("is an edit that can be undone", async () => {
    const { sync, log } = setup();
    await sync.open();
    await sync.restore(external);
    expect(mustParse(log.disk)).toEqual(boardOf("a", "b"));
    sync.session?.undo();
    expect(sync.session?.board).toEqual(boardOf("a"));
  });

  it("replaces a broken file after snapshotting it", async () => {
    const { sync, log } = setup("broken");
    await sync.open();
    await sync.restore(external);
    expect(log.snapshots).toEqual(["broken"]);
    expect(log.disk).toBe(external);
    expect(sync.session?.board).toEqual(boardOf("a", "b"));
  });

  it("refuses a snapshot that is itself broken", async () => {
    const { sync, log } = setup();
    await sync.open();
    await sync.restore("{");
    expect([log.disk, log.notices.length]).toEqual([original, 1]);
  });
});
