import { debounce, FileView, Notice, Scope, type TFile, type WorkspaceLeaf } from "obsidian";
import { isObject, type Board, type ParseResult } from "../core/canvas";
import type { Camera } from "../core/geometry";
import { conflictPath } from "../core/session";
import { BoardSync } from "../core/sync";
import { BoardCanvas } from "../ui/board-canvas";
import type { SnapshotStore } from "./snapshots";

export const VIEW_TYPE = "visual-board";

const SAVE_DELAY = 1000;
const cameraKey = (path: string) => `visual-board:camera:${path}`;

export class BoardView extends FileView {
  private canvas: BoardCanvas | null = null;
  private sync: BoardSync | null = null;
  private errorEl: HTMLElement | null = null;
  private cameraReady = false;
  // Without the resetTimer flag, continuous editing cannot postpone saving forever.
  private readonly saveSoon = debounce(() => void this.sync?.save(), SAVE_DELAY);

  constructor(leaf: WorkspaceLeaf, private readonly snapshots: SnapshotStore) {
    super(leaf);
    this.icon = "layout-template";
    this.scope = new Scope(this.app.scope);
    this.registerKeys(this.scope);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  override onload(): void {
    super.onload();
    this.contentEl.addClass("vb-view");
    this.registerEvent(this.app.vault.on("modify", (file) => {
      if (file === this.file) void this.sync?.externalChange();
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      this.sync?.session?.renamePath(oldPath, file.path);
      this.refresh();
    }));
  }

  override async onLoadFile(file: TFile): Promise<void> {
    this.cameraReady = false;
    this.canvas = this.addChild(new BoardCanvas(this.contentEl, {
      edit: (board) => { this.edit(board); },
      undo: () => { this.undo(); },
      redo: () => { this.redo(); },
    }));
    this.sync = this.createSync(file);
    await this.sync.open();
  }

  override async onUnloadFile(file: TFile): Promise<void> {
    const { canvas, sync } = this;
    this.canvas = null;
    this.sync = null;
    this.saveSoon.cancel();
    if (canvas) {
      if (this.cameraReady) this.app.saveLocalStorage(cameraKey(file.path), canvas.camera);
      this.removeChild(canvas);
    }
    this.contentEl.empty();
    this.errorEl = null;
    await sync?.close();
  }

  override onResize(): void {
    super.onResize();
    this.placeCamera();
  }

  /** Writes pending edits now. */
  async flush(): Promise<void> {
    await this.sync?.close();
  }

  fit(): void {
    this.canvas?.fit();
  }

  async restore(snapshotPath: string): Promise<void> {
    await this.sync?.restore(await this.snapshots.read(snapshotPath));
  }

  private createSync(file: TFile): BoardSync {
    const { vault } = this.app;
    return new BoardSync(
      {
        read: () => vault.read(file),
        process: async (update) => { await vault.process(file, update); },
        saveConflictCopy: async (text) => {
          const now = Date.now();
          let path = conflictPath(file.path, new Date(now));
          for (let i = 1; vault.getAbstractFileByPath(path); i++) {
            path = conflictPath(file.path, new Date(now + i * 1000));
          }
          await vault.create(path, text);
          return path;
        },
        saveSnapshot: (text) => this.snapshots.save(file.path, text),
      },
      {
        show: (result) => { if (this.file === file) this.show(result); },
        notify: (message) => { new Notice(message, 10000); },
      },
    );
  }

  private show(result: ParseResult): void {
    this.errorEl?.remove();
    this.errorEl = null;
    this.contentEl.toggleClass("is-broken", !result.ok);
    if (result.ok) {
      this.refresh();
      this.placeCamera();
      return;
    }
    this.errorEl = this.contentEl.createDiv({ cls: "vb-error", attr: { role: "alert" } });
    this.errorEl.createEl("h3", { text: "This board cannot be read" });
    this.errorEl.createEl("p", { text: result.error });
    this.errorEl.createEl("p", {
      text: "The file has not been changed. Repair it in a text editor, or run the command “Restore a snapshot”.",
    });
  }

  private refresh(): void {
    const session = this.sync?.session;
    if (session) this.canvas?.show(session.board, session);
  }

  /** The pane may have no size yet when the file loads, for example in a background tab. */
  private placeCamera(): void {
    if (this.cameraReady || !this.canvas || !this.file || !this.sync?.session) return;
    if (this.contentEl.clientWidth === 0) return;
    const saved: unknown = this.app.loadLocalStorage(cameraKey(this.file.path));
    if (isCamera(saved)) this.canvas.camera = saved;
    else this.canvas.fit();
    this.cameraReady = true;
  }

  private edit(board: Board): void {
    this.change((session) => { session.edit(board); });
  }

  private undo(): void {
    this.change((session) => { session.undo(); });
  }

  private redo(): void {
    this.change((session) => { session.redo(); });
  }

  private change(action: (session: NonNullable<BoardSync["session"]>) => void): void {
    const session = this.sync?.session;
    if (!session) return;
    action(session);
    this.refresh();
    this.saveSoon();
  }

  private registerKeys(scope: Scope): void {
    const on = (modifiers: ("Mod" | "Shift")[], key: string, action: () => boolean | undefined) =>
      scope.register(modifiers, key, () => (action() === false ? undefined : false));
    const run = (action: () => void) => () => {
      action();
      return undefined;
    };
    on([], "Delete", run(() => this.canvas?.deleteSelection()));
    on([], "Backspace", run(() => this.canvas?.deleteSelection()));
    on([], "Escape", () => this.canvas?.cancel());
    on(["Mod"], "a", run(() => this.canvas?.selectAll()));
    on(["Mod"], "d", run(() => this.canvas?.duplicateSelection()));
    on(["Mod"], "z", run(() => { this.undo(); }));
    on(["Mod", "Shift"], "z", run(() => { this.redo(); }));
  }
}

function isCamera(value: unknown): value is Camera {
  return isObject(value) && [value.x, value.y, value.zoom].every(Number.isFinite) && Number(value.zoom) > 0;
}
