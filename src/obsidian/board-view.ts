import { debounce, FileView, normalizePath, Notice, Scope, type TAbstractFile, type TFile, type WorkspaceLeaf } from "obsidian";
import { isObject, type Board, type ParseResult } from "../core/canvas";
import { parseDroppedFiles } from "../core/content";
import type { Camera, Point, Size } from "../core/geometry";
import { conflictPath } from "../core/session";
import { BoardSync } from "../core/sync";
import { BoardCanvas } from "../ui/board-canvas";
import { CardContent, isImage } from "../ui/card-content";
import { NameModal } from "./name-modal";
import type { SnapshotStore } from "./snapshots";

export const VIEW_TYPE = "visual-board";

const SAVE_DELAY = 1000;
const NOTE_SIZE: Size = { width: 320, height: 240 };
const FILE_SIZE: Size = { width: 260, height: 90 };
const IMAGE_WIDTH = 320;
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
    const { metadataCache, vault } = this.app;
    const refresh = (file: TAbstractFile) => { this.canvas?.refreshFile(file.path); };
    this.registerEvent(vault.on("modify", (file) => {
      if (file === this.file) void this.sync?.externalChange();
      else refresh(file);
    }));
    this.registerEvent(vault.on("create", refresh));
    this.registerEvent(vault.on("delete", refresh));
    // Cards that show one section of a note need the new heading positions, which come later.
    this.registerEvent(metadataCache.on("changed", refresh));
    this.registerEvent(vault.on("rename", (file, oldPath) => {
      this.sync?.session?.renamePath(oldPath, file.path);
      this.refresh();
    }));
  }

  override async onLoadFile(file: TFile): Promise<void> {
    this.cameraReady = false;
    const { workspace } = this.app;
    this.canvas = this.addChild(new BoardCanvas(this.contentEl, {
      edit: (board) => { this.edit(board); },
      undo: () => { this.undo(); },
      redo: () => { this.redo(); },
      openFile: (path) => void workspace.openLinkText(path, "", "tab"),
      openLink: (link, source) => void workspace.openLinkText(link, source, "tab"),
      createNote: () => { this.createNote(file); },
      drop: (data, at) => this.drop(data, at),
    }, new CardContent(this.app, () => file.path)));
    this.sync = this.createSync(file);
    await this.sync.open();
  }

  override async onUnloadFile(file: TFile): Promise<void> {
    const { canvas, sync } = this;
    canvas?.finishEditing();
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
    this.canvas?.finishEditing();
    await this.sync?.close();
  }

  fit(): void {
    this.canvas?.fit();
  }

  async restore(snapshotPath: string): Promise<void> {
    await this.sync?.restore(await this.snapshots.read(snapshotPath));
  }

  private createNote(board: TFile): void {
    new NameModal(this.app, "New note", (name) => {
      const { fileManager, vault } = this.app;
      const folder = fileManager.getNewFileParent(board.path).path;
      let path = normalizePath(`${folder}/${name}.md`);
      for (let i = 1; vault.getAbstractFileByPath(path); i++) path = normalizePath(`${folder}/${name} ${i}.md`);
      vault.create(path, "").then(
        (file) => this.addFiles([file]),
        (error: unknown) => new Notice(`Could not create the note: ${String(error)}`),
      );
    }).open();
  }

  private drop(data: DataTransfer, at: Point): boolean {
    const { vault } = this.app;
    const files = parseDroppedFiles(data.getData("text/plain"), vault.getName())
      .map((path) => vault.getFileByPath(path) ?? vault.getFileByPath(`${path}.md`))
      .filter((file) => file !== null);
    void this.addFiles(files, at);
    return files.length > 0;
  }

  private async addFiles(files: TFile[], at?: Point): Promise<void> {
    const { canvas } = this;
    const cards = await Promise.all(files.map(async (file) => ({
      type: "file",
      size: await this.cardSize(file),
      fields: { file: file.path },
    })));
    // The view may have switched to another board while images were measured.
    if (cards.length > 0 && canvas === this.canvas) canvas?.add(cards, at);
  }

  private async cardSize(file: TFile): Promise<Size> {
    if (file.extension === "md") return NOTE_SIZE;
    if (!isImage(file)) return FILE_SIZE;
    const image = new Image();
    image.src = this.app.vault.getResourcePath(file);
    try {
      await image.decode();
    } catch {
      return FILE_SIZE;
    }
    const width = Math.min(IMAGE_WIDTH, Math.max(80, image.naturalWidth));
    return { width, height: Math.round((width * image.naturalHeight) / image.naturalWidth) || width };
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
    // While typing, these keys belong to the text field.
    const run = (action: () => void) => () => {
      if (!this.canvas || this.canvas.editing) return false;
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
