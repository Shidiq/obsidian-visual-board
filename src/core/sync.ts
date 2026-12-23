import { parseBoard, serializeBoard, type ParseResult } from "./canvas";
import { BoardSession, type Reconciliation } from "./session";

export interface BoardIo {
  read(): Promise<string>;
  /** Must be atomic, and must not touch the file when the text comes back unchanged. */
  process(update: (text: string) => string): Promise<void>;
  /** Returns the path of the new file. */
  saveConflictCopy(text: string): Promise<string>;
  saveSnapshot(text: string): Promise<void>;
}

export interface BoardEvents {
  /** The board was replaced, or could not be read and must be shown read-only. */
  show(result: ParseResult): void;
  notify(message: string): void;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Moves one open board between memory and disk. Steps run one at a time, in call order. */
export class BoardSync {
  /** Null until opened, and while the file on disk is not a valid board. */
  session: BoardSession | null = null;
  private queue: Promise<void> = Promise.resolve();
  private snapshotTaken = false;

  constructor(
    private readonly io: BoardIo,
    private readonly events: BoardEvents,
  ) {}

  open(): Promise<void> {
    return this.enqueue("open", async () => {
      this.adopt(parseBoard(await this.io.read()));
    });
  }

  /** Call when the file was modified, including by our own writes. */
  externalChange(): Promise<void> {
    return this.enqueue("reload", async () => {
      const text = await this.io.read();
      if (this.session) await this.settle(this.session, this.session.reconcile(text));
      else this.adopt(parseBoard(text));
    });
  }

  save(): Promise<void> {
    return this.enqueue("save", () => this.write());
  }

  /** Last chance to save: edits that cannot be written go to a conflict copy. */
  async close(): Promise<void> {
    await this.save();
    await this.enqueue("save", async () => {
      if (this.session?.dirty) await this.saveCopy(this.session);
    });
  }

  restore(text: string): Promise<void> {
    return this.enqueue("restore", async () => {
      const result = parseBoard(text);
      if (!result.ok) throw new Error(result.error);
      if (this.session) {
        this.session.edit(result.board);
        this.events.show(result);
        await this.write();
      } else {
        await this.takeSnapshot();
        await this.io.process(() => text);
        this.adopt(result);
      }
    });
  }

  private enqueue(action: string, step: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(step).catch((error: unknown) => {
      this.events.notify(`Could not ${action} the board: ${messageOf(error)}`);
    });
    return this.queue;
  }

  private adopt(result: ParseResult): void {
    if (!result.ok) this.session = null;
    else if (this.session) this.session.load(result.board);
    else this.session = new BoardSession(result.board);
    this.events.show(result);
  }

  private async write(): Promise<void> {
    const session = this.session;
    if (!session?.dirty) return;
    await this.takeSnapshot();
    const outcome: { value: ReturnType<BoardSession["beginSave"]> } = { value: { kind: "unchanged" } };
    await this.io.process((text) => {
      outcome.value = session.beginSave(text);
      return outcome.value.kind === "write" ? outcome.value.text : text;
    });
    const result = outcome.value;
    if (result.kind === "write") session.reconcile(result.text);
    else await this.settle(session, result);
  }

  private async settle(session: BoardSession, result: Reconciliation): Promise<void> {
    if (result.kind === "unchanged") return;
    if (result.kind === "conflict") await this.saveCopy(session);
    this.adopt(result.disk);
  }

  private async saveCopy(session: BoardSession): Promise<void> {
    let saved;
    // The user can keep editing while a copy is being written.
    do {
      saved = session.board;
      const path = await this.io.saveConflictCopy(serializeBoard(saved));
      this.events.notify(`The board changed outside this view. Your version was saved as ${path}`);
    } while (session.board !== saved);
  }

  private async takeSnapshot(): Promise<void> {
    if (this.snapshotTaken) return;
    try {
      await this.io.saveSnapshot(await this.io.read());
      this.snapshotTaken = true;
    } catch (error) {
      // Losing the current edits would be worse than missing a snapshot.
      this.events.notify(`Could not save a snapshot: ${messageOf(error)}`);
    }
  }
}
