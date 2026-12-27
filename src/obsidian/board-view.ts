import {
  debounce, FileView, getFrontMatterInfo, Notice, Platform, Scope, setIcon, TFile, TFolder, Vault,
  type TAbstractFile, type ViewStateResult, type WorkspaceLeaf,
} from "obsidian";
import { isObject, parseBoard, type Board, type ParseResult } from "../core/canvas";
import { parseDroppedFiles } from "../core/content";
import type { Camera, Point, Size } from "../core/geometry";
import { collectEntries, enterBoard, isBoardPath } from "../core/nesting";
import { availablePath, baseName, isInFolder } from "../core/paths";
import { conflictPath, type FileMove } from "../core/session";
import { BoardSync } from "../core/sync";
import { BoardCanvas } from "../ui/board-canvas";
import { CardContent, isImage } from "../ui/card-content";
import { UnsortedPanel } from "../ui/unsorted-panel";
import { NameModal } from "./name-modal";
import { SearchModal } from "./search-modal";
import type { Settings } from "./settings";
import type { SnapshotStore } from "./snapshots";

export const VIEW_TYPE = "visual-board";

const SAVE_DELAY = 1000;
const PANEL_DELAY = 100;
const NOTE_SIZE: Size = { width: 320, height: 240 };
const FILE_SIZE: Size = { width: 260, height: 90 };
const IMAGE_WIDTH = 320;
const cameraKey = (path: string) => `visual-board:camera:${path}`;

export class BoardView extends FileView {
  /** Mobile only shows boards; editing happens in native Canvas. */
  readonly readOnly = Platform.isMobile;
  private canvas: BoardCanvas | null = null;
  private sync: BoardSync | null = null;
  private panel: UnsortedPanel | null = null;
  private mainEl: HTMLElement | null = null;
  private trailEl: HTMLElement | null = null;
  private errorEl: HTMLElement | null = null;
  /** The boards this one was opened from, outermost first. */
  private trail: string[] = [];
  /** Cards to bring into view once the board is on screen. */
  private pendingFocus: string[] = [];
  private movingFiles = false;
  private cameraReady = false;
  // Without the resetTimer flag, continuous editing cannot postpone saving forever.
  private readonly saveSoon = debounce(() => void this.sync?.save(), SAVE_DELAY);
  private readonly refreshPanelSoon = debounce(() => { this.panel?.refresh(); }, PANEL_DELAY, true);

  constructor(
    leaf: WorkspaceLeaf,
    private readonly snapshots: SnapshotStore,
    private readonly settings: Settings,
  ) {
    super(leaf);
    this.icon = "layout-template";
    this.scope = new Scope(this.app.scope);
    this.registerKeys(this.scope);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), trail: this.trail };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const trail = isObject(state) && Array.isArray(state.trail) ? state.trail : [];
    this.trail = trail.filter(isBoardPath);
    await super.setState(state, result);
    this.showTrail();
  }

  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    if (!isObject(state) || !Array.isArray(state.focus)) return;
    this.pendingFocus = state.focus.filter((id) => typeof id === "string");
    this.applyFocus();
  }

  override onload(): void {
    super.onload();
    this.contentEl.addClass("vb-view");
    const { metadataCache, vault } = this.app;
    const refreshPanel = (path: string) => {
      const folder = this.settings.unsortedFolder;
      if (path === folder || isInFolder(path, folder) || isInFolder(folder, path)) this.refreshPanelSoon();
    };
    const refresh = (file: TAbstractFile) => {
      this.canvas?.refreshFile(file.path);
      refreshPanel(file.path);
    };
    this.registerEvent(vault.on("modify", (file) => {
      if (file === this.file) void this.sync?.externalChange();
      else refresh(file);
    }));
    this.registerEvent(vault.on("create", refresh));
    this.registerEvent(vault.on("delete", refresh));
    // Cards that show one section of a note need the new heading positions, which come later.
    this.registerEvent(metadataCache.on("changed", (file) => { this.canvas?.refreshFile(file.path, true); }));
    this.registerEvent(vault.on("rename", (file, oldPath) => {
      // A card may have been waiting for a file with this name.
      this.canvas?.refreshFile(file.path);
      const session = this.sync?.session;
      const before = session?.board;
      session?.renamePath(oldPath, file.path);
      // Drawing again would cancel a drag, and renaming a folder reports every file in it.
      if (session?.board !== before) this.refresh();
      this.trail = this.trail.map((path) => (path === oldPath ? file.path : path));
      this.showTrail();
      refreshPanel(oldPath);
      refreshPanel(file.path);
    }));
  }

  override async onLoadFile(file: TFile): Promise<void> {
    this.cameraReady = false;
    const { workspace } = this.app;
    this.mainEl = this.contentEl.createDiv("vb-main");
    this.canvas = this.addChild(new BoardCanvas(this.mainEl, {
      readOnly: this.readOnly,
      edit: (board, undoMoves) => { this.edit(board, undoMoves); },
      undo: () => { this.undo(); },
      redo: () => { this.redo(); },
      openFile: (path) => {
        const target = this.app.vault.getFileByPath(path);
        if (target && isBoardPath(path)) void this.goTo(path, enterBoard(this.trail, file.path, path));
        // Not by link text, which would cut off a name like "C# notes.md" at the "#".
        else if (target) void workspace.getLeaf("tab").openFile(target);
        // Obsidian creates missing notes and boards, which one tap on a read-only board must not do.
        // For any other type it would create a note, such as "photo.png.md".
        else if (!this.readOnly && /\.(md|canvas)$/.test(path)) void workspace.openLinkText(path, "", "tab");
      },
      openLink: (link, source) => void workspace.openLinkText(link, source, "tab"),
      createNote: () => { this.createFile("New note", this.app.fileManager.getNewFileParent(file.path), "md"); },
      createBoard: () => { this.createFile("New board", file.parent, "canvas"); },
      search: () => void this.search(),
      editInCanvas: () => void this.leaf.openFile(file),
      drop: (data, at) => this.drop(data, at),
    }, new CardContent(this.app, () => file.path)));
    this.trailEl = this.mainEl.createEl("nav", "vb-trail");
    this.showTrail();
    if (!this.readOnly) this.panel = this.addChild(new UnsortedPanel(this.contentEl, this.app, {
      folder: () => this.settings.unsortedFolder,
      files: () => this.unsortedFiles(),
      add: (item) => void this.addFiles([item]),
      open: (item) => void workspace.getLeaf("tab").openFile(item),
      createFolder: () => void this.ensureFolder(this.settings.unsortedFolder).then(() => { this.refreshUnsorted(); }),
    }));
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
    if (this.panel) this.removeChild(this.panel);
    this.panel = this.mainEl = this.trailEl = null;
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

  refreshUnsorted(): void {
    this.panel?.refresh();
  }

  async search(): Promise<void> {
    const { file } = this;
    const session = this.sync?.session;
    if (!file || !session) return;
    this.canvas?.finishEditing();
    const { vault } = this.app;
    const read = async (path: string) => {
      const target = vault.getFileByPath(path);
      return target ? vault.cachedRead(target) : null;
    };
    const entries = await collectEntries(file.path, session.board, {
      board: async (path) => {
        const text = await read(path);
        const result = text === null ? null : parseBoard(text);
        return result?.ok ? result.board : null;
      },
      note: async (path) => {
        const text = (await read(path)) ?? "";
        return text.slice(getFrontMatterInfo(text).contentStart);
      },
    });
    new SearchModal(this.app, entries, (entry) => {
      // Entry trails start at this board, which has a trail of its own.
      if (entry.board === file.path) this.setEphemeralState({ focus: entry.focus });
      else void this.goTo(entry.board, enterBoard([...this.trail, ...entry.trail.slice(0, -1)], entry.trail.at(-1) ?? file.path, entry.board), entry.focus);
    }).open();
  }

  fit(): void {
    this.canvas?.fit();
  }

  async restore(snapshotPath: string): Promise<void> {
    if (this.readOnly) return;
    await this.sync?.restore(await this.snapshots.read(snapshotPath));
  }

  private goTo(path: string, trail: string[], focus: string[] = []): Promise<void> {
    return this.leaf.setViewState({ type: VIEW_TYPE, state: { file: path, trail }, active: true }, { focus });
  }

  private showTrail(): void {
    const { trailEl, trail } = this;
    if (!trailEl) return;
    trailEl.empty();
    trailEl.toggle(trail.length > 0);
    trail.forEach((path, index) => {
      const button = trailEl.createEl("button", { text: baseName(path) });
      button.onclick = () => void this.goTo(path, trail.slice(0, index));
      setIcon(trailEl.createSpan("vb-icon"), "chevron-right");
    });
    if (this.file) trailEl.createSpan({ text: this.file.basename, attr: { "aria-current": "page" } });
  }

  private unsortedFiles(): TFile[] | null {
    const folder = this.app.vault.getFolderByPath(this.settings.unsortedFolder);
    if (!folder) return null;
    const files: TFile[] = [];
    Vault.recurseChildren(folder, (item) => { if (item instanceof TFile) files.push(item); });
    return files.sort((a, b) => b.stat.ctime - a.stat.ctime);
  }

  private async ensureFolder(path: string): Promise<void> {
    const { vault } = this.app;
    if (path !== "" && !(await vault.adapter.exists(path))) await vault.createFolder(path);
  }

  private freePath(folder: string, fileName: string): Promise<string> {
    // The adapter also notices names that differ only in case, where the file system does.
    return availablePath(folder, fileName, (path) => this.app.vault.adapter.exists(path));
  }

  private createFile(heading: string, folder: TFolder | null, extension: string): void {
    new NameModal(this.app, heading, (name) => {
      this.freePath(folder?.path ?? "", `${name}.${extension}`)
        .then((path) => this.app.vault.create(path, ""))
        .then((file) => this.addFiles([file]))
        .catch((error: unknown) => new Notice(`Could not create the file: ${String(error)}`));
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

  /** Adds cards for files. Unsorted files move to the board's folder first; undo takes them back. */
  private async addFiles(files: TFile[], at?: Point): Promise<void> {
    const { canvas, file: board } = this;
    if (!canvas || !board || files.length === 0) return;
    const isOpen = () => canvas === this.canvas && Boolean(this.sync?.session);
    if (!isOpen()) {
      new Notice("This board cannot be read, so nothing can be added to it.");
      return;
    }
    const undoMoves: FileMove[] = [];
    const cards = [];
    for (const file of files) {
      const from = file.path;
      if (isInFolder(from, this.settings.unsortedFolder) && file.parent !== board.parent) {
        const moved = await this.moveFile(file, board.parent?.path ?? "", file.name);
        if (!moved) continue;
        undoMoves.push({ path: file.path, target: from });
      }
      cards.push({ type: "file", size: await this.cardSize(file), fields: { file: file.path } });
    }
    if (isOpen()) {
      if (cards.length > 0) canvas.add(cards, at, undoMoves);
    } else {
      // The view closed or the board broke in the meantime, so there is nowhere to put the cards.
      await this.moveBack(undoMoves);
    }
  }

  /** Never replaces a file: a taken name gets a number. Returns false, with a notice, on failure. */
  private async moveFile(file: TFile, folder: string, name: string): Promise<boolean> {
    const { fileManager, vault } = this.app;
    try {
      await this.ensureFolder(folder === "/" ? "" : folder);
      const target = await this.freePath(folder, name);
      await new Promise<void>((resolve, reject) => {
        // renameFile waits for the "Update links" dialog, but the file itself moves right away.
        const ref = vault.on("rename", (moved) => { if (moved === file) resolve(); });
        fileManager.renameFile(file, target).then(resolve, reject).finally(() => { vault.offref(ref); });
      });
      return true;
    } catch (error) {
      new Notice(`Could not move ${file.name}: ${String(error)}`);
      return false;
    }
  }

  private async moveBack(moves: FileMove[]): Promise<void> {
    this.movingFiles = true;
    for (const { path, target } of moves) {
      if (path === target) continue;
      const file = this.app.vault.getFileByPath(path);
      const slash = target.lastIndexOf("/");
      if (file) await this.moveFile(file, target.slice(0, Math.max(0, slash)), target.slice(slash + 1));
      else new Notice(`Could not move ${path}: the file no longer exists.`);
    }
    this.movingFiles = false;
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
    this.errorEl = (this.mainEl ?? this.contentEl).createDiv({ cls: "vb-error", attr: { role: "alert" } });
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
    if (!this.mainEl?.clientWidth) return;
    const saved: unknown = this.app.loadLocalStorage(cameraKey(this.file.path));
    if (isCamera(saved)) this.canvas.camera = saved;
    else this.canvas.fit();
    this.cameraReady = true;
    this.applyFocus();
    // On mobile this would only draw a focus ring around the whole board.
    if (!this.readOnly && this.app.workspace.getActiveViewOfType(BoardView) === this) this.canvas.focus();
  }

  private applyFocus(): void {
    if (!this.cameraReady || this.pendingFocus.length === 0) return;
    this.canvas?.reveal(this.pendingFocus);
    this.pendingFocus = [];
  }

  private edit(board: Board, undoMoves?: FileMove[]): void {
    this.change((session) => {
      session.edit(board, undoMoves);
      return [];
    });
  }

  private undo(): void {
    this.change((session) => session.undo());
  }

  private redo(): void {
    this.change((session) => session.redo());
  }

  /** The action returns files to move. Until they have arrived, their paths are not reliable. */
  private change(action: (session: NonNullable<BoardSync["session"]>) => FileMove[]): void {
    const session = this.sync?.session;
    if (!session || this.movingFiles || this.readOnly) return;
    const moves = action(session);
    this.refresh();
    this.saveSoon();
    if (moves.length > 0) void this.moveBack(moves);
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
    on(["Mod"], "f", run(() => void this.search()));
    on(["Mod"], "d", run(() => this.canvas?.duplicateSelection()));
    on(["Mod"], "z", run(() => { this.undo(); }));
    on(["Mod", "Shift"], "z", run(() => { this.redo(); }));
  }
}

function isCamera(value: unknown): value is Camera {
  return isObject(value) && [value.x, value.y, value.zoom].every(Number.isFinite) && Number(value.zoom) > 0;
}
