import { expect, it } from "vitest";
import { SnapshotStore } from "../src/obsidian/snapshots";

/** Pass a normalizer to imitate a file system that ignores case, like the default on macOS. */
function fakeAdapter(key = (path: string) => path) {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  const under = (dir: string) => (path: string) =>
    path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes("/");
  return {
    exists: (path: string) => Promise.resolve(files.has(key(path)) || dirs.has(key(path))),
    mkdir: (path: string) => {
      key(path).split("/").forEach((_, i, parts) => dirs.add(parts.slice(0, i + 1).join("/")));
      return Promise.resolve();
    },
    list: (dir: string) =>
      Promise.resolve({ files: [...files.keys()].filter(under(key(dir))), folders: [...dirs].filter(under(key(dir))) }),
    read: (path: string) => Promise.resolve(files.get(key(path)) ?? ""),
    write: (path: string, data: string) => {
      if (!dirs.has(key(path.slice(0, path.lastIndexOf("/"))))) return Promise.reject(new Error(`no folder: ${path}`));
      files.set(key(path), data);
      return Promise.resolve();
    },
    remove: (path: string) => Promise.resolve(void files.delete(key(path))),
    rename: (from: string, to: string) => {
      const data = files.get(key(from)) ?? "";
      files.delete(key(from));
      files.set(key(to), data);
      return Promise.resolve();
    },
  };
}

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));

it("keeps the ten newest snapshots, newest first", async () => {
  const store = new SnapshotStore(fakeAdapter(), "root");
  for (let i = 0; i < 13; i++) await store.save("Boards/A.canvas", `v${i}`, at(i));
  const list = await store.list("Boards/A.canvas");
  expect(list).toHaveLength(10);
  expect(list[0]?.at).toEqual(at(12));
  expect(await store.read(list[0]?.path ?? "")).toBe("v12");
  expect(await store.read(list[9]?.path ?? "")).toBe("v3");
});

it("does not spend a slot on content identical to the newest snapshot", async () => {
  const store = new SnapshotStore(fakeAdapter(), "root");
  await store.save("A.canvas", "same", at(1));
  await store.save("A.canvas", "same", at(2));
  expect(await store.list("A.canvas")).toHaveLength(1);
});

it("keeps boards apart and lists nothing for an unknown board", async () => {
  const store = new SnapshotStore(fakeAdapter(), "root");
  await store.save("A.canvas", "a", at(1));
  expect(await store.list("B.canvas")).toEqual([]);
});

it("follows a renamed board", async () => {
  const store = new SnapshotStore(fakeAdapter(), "root");
  await store.save("A.canvas", "a", at(1));
  await store.rename("A.canvas", "New/B.canvas");
  await store.rename("never-saved.canvas", "x.canvas");
  expect(await store.list("A.canvas")).toEqual([]);
  expect(await store.list("New/B.canvas")).toHaveLength(1);
});

it("keeps snapshots when only the case of the board name changes", async () => {
  const store = new SnapshotStore(fakeAdapter((path) => path.toLowerCase()), "root");
  await store.save("Plan.canvas", "a", at(1));
  await store.rename("Plan.canvas", "plan.canvas");
  const [snapshot] = await store.list("plan.canvas");
  expect(await store.read(snapshot?.path ?? "")).toBe("a");
});
