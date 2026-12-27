import type { DataAdapter } from "obsidian";

export interface Snapshot {
  path: string;
  at: Date;
}

type SnapshotAdapter = Pick<DataAdapter, "exists" | "list" | "mkdir" | "read" | "remove" | "rename" | "write">;

const MAX_PER_BOARD = 10;

/** One folder per board, mirroring the board's vault path. File names are epoch milliseconds. */
export class SnapshotStore {
  constructor(
    private readonly adapter: SnapshotAdapter,
    private readonly root: string,
  ) {}

  async save(boardPath: string, text: string, at = new Date()): Promise<void> {
    const existing = await this.list(boardPath);
    const newest = existing[0];
    if (newest && (await this.read(newest.path)) === text) return;
    const folder = this.folder(boardPath);
    await this.adapter.mkdir(folder);
    await this.adapter.write(`${folder}/${at.getTime()}.canvas`, text);
    for (const old of existing.slice(MAX_PER_BOARD - 1)) await this.adapter.remove(old.path);
  }

  /** Newest first. */
  async list(boardPath: string): Promise<Snapshot[]> {
    const folder = this.folder(boardPath);
    if (!(await this.adapter.exists(folder))) return [];
    const { files } = await this.adapter.list(folder);
    return files
      .flatMap((path) => {
        const time = /\/(\d+)\.canvas$/.exec(path)?.[1];
        return time ? [{ path, at: new Date(Number(time)) }] : [];
      })
      .sort((a, b) => b.at.getTime() - a.at.getTime());
  }

  read(snapshotPath: string): Promise<string> {
    return this.adapter.read(snapshotPath);
  }

  /** Merges into the target folder, which may still hold snapshots of a deleted board. */
  async rename(from: string, to: string): Promise<void> {
    for (const { path, at } of await this.list(from)) {
      await this.adapter.mkdir(this.folder(to));
      // Copying and then removing would lose the file when both names differ only in case.
      await this.adapter.rename(path, `${this.folder(to)}/${at.getTime()}.canvas`);
    }
  }

  private folder(boardPath: string): string {
    return `${this.root}/${boardPath}`;
  }
}
