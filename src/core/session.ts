import { jsonEqual, parseBoard, serializeBoard, type Board, type ParseResult } from "./canvas";

/**
 * What the file on disk means for the open board:
 * - unchanged: nothing to do
 * - reload: no local edits; show the disk version, or its parse error read-only
 * - conflict: save the local board as a conflict copy first, then do the same as reload
 */
export type Reconciliation =
  | { kind: "unchanged" }
  | { kind: "reload" | "conflict"; disk: ParseResult };

/** One open board: its undo history and its relation to the file on disk. */
export class BoardSession {
  private present: Board;
  private past: Board[] = [];
  private future: Board[] = [];
  /** The last disk content we know of. */
  private base: Board;
  /** Content handed out for writing. It may reach disk before we hear about it. */
  private pending: Board | null = null;

  constructor(board: Board) {
    this.present = this.base = board;
  }

  get board(): Board {
    return this.present;
  }

  get dirty(): boolean {
    return !jsonEqual(this.present, this.base);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  edit(next: Board): void {
    if (jsonEqual(next, this.present)) return;
    this.past.push(this.present);
    this.future = [];
    this.present = next;
  }

  undo(): void {
    const previous = this.past.pop();
    if (!previous) return;
    this.future.push(this.present);
    this.present = previous;
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.present);
    this.present = next;
  }

  /** Replaces the board with the disk version. Old undo steps would revert outside changes. */
  load(board: Board): void {
    this.present = this.base = board;
    this.pending = null;
    this.past = [];
    this.future = [];
  }

  /** Call whenever the file changed. Never touches the local board; the caller acts on the result. */
  reconcile(diskText: string): Reconciliation {
    const disk = parseBoard(diskText);
    if (disk.ok) {
      const known = [this.base, this.pending, this.present].some((board) => jsonEqual(disk.board, board));
      if (known) {
        this.base = disk.board;
        return { kind: "unchanged" };
      }
    }
    return { kind: this.dirty ? "conflict" : "reload", disk };
  }

  /** Call inside Vault.process with the current file content, so check and write are atomic. */
  beginSave(diskText: string): Reconciliation | { kind: "write"; text: string } {
    const result = this.reconcile(diskText);
    if (result.kind !== "unchanged" || !this.dirty) return result;
    this.pending = this.present;
    return { kind: "write", text: serializeBoard(this.present) };
  }
}

export function conflictPath(path: string, at: Date): string {
  const timestamp = at.toISOString().slice(0, 19).replaceAll(":", "-");
  return `${path.replace(/\.canvas$/, "")}.conflict-${timestamp}Z.canvas`;
}
