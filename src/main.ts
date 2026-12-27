import { FuzzySuggestModal, Notice, Plugin, TFile, type App } from "obsidian";
import { BoardView, VIEW_TYPE } from "./obsidian/board-view";
import { readSettings, VisualBoardSettingTab } from "./obsidian/settings";
import { SnapshotStore, type Snapshot } from "./obsidian/snapshots";

export default class VisualBoardPlugin extends Plugin {
  override async onload(): Promise<void> {
    const { vault, workspace } = this.app;
    const folder = this.manifest.dir ?? `${vault.configDir}/plugins/${this.manifest.id}`;
    const snapshots = new SnapshotStore(vault.adapter, `${folder}/snapshots`);

    const settings = readSettings(await this.loadData());
    const settingsChanged = () => {
      void this.saveData(settings);
      for (const view of this.openViews()) view.refreshUnsorted();
    };
    this.addSettingTab(new VisualBoardSettingTab(this.app, this, settings, settingsChanged));

    // registerExtensions is deliberately not called: native Canvas stays the default for .canvas.
    this.registerView(VIEW_TYPE, (leaf) => new BoardView(leaf, snapshots, settings));

    this.addCommand({
      id: "open",
      name: "Open as Visual Board",
      checkCallback: (checking) => {
        const file = workspace.getActiveFile();
        if (!isBoard(file)) return false;
        if (!checking) void this.open(file);
        return true;
      },
    });
    this.addViewCommand("fit", "Zoom to fit", (view) => { view.fit(); });
    this.addViewCommand("search", "Search this board and nested boards", (view) => void view.search());
    this.addViewCommand("restore-snapshot", "Restore a snapshot", (view, file) => {
      void snapshots.list(file.path).then((list) => {
        if (list.length === 0) new Notice("This board has no snapshots yet.");
        else new SnapshotModal(this.app, list, (snapshot) => void view.restore(snapshot.path)).open();
      });
    }, true);

    this.registerEvent(workspace.on("file-menu", (menu, file) => {
      if (!isBoard(file)) return;
      menu.addItem((item) =>
        item.setTitle("Open as Visual Board").setIcon("layout-template").onClick(() => void this.open(file)),
      );
    }));
    this.registerEvent(vault.on("rename", (file, oldPath) => {
      if (isBoard(file)) void snapshots.rename(oldPath, file.path);
      if (oldPath !== settings.unsortedFolder) return;
      settings.unsortedFolder = file.path;
      settingsChanged();
    }));
    this.registerEvent(workspace.on("quit", (tasks) => {
      for (const view of this.openViews()) tasks.add(() => view.flush());
    }));
  }

  private openViews(): BoardView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map(({ view }) => view).filter((view) => view instanceof BoardView);
  }

  private addViewCommand(id: string, name: string, run: (view: BoardView, file: TFile) => void, edits = false): void {
    this.addCommand({
      id,
      name,
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(BoardView);
        if (!view?.file || (edits && view.readOnly)) return false;
        if (!checking) run(view, view.file);
        return true;
      },
    });
  }

  private async open(file: TFile): Promise<void> {
    await this.app.workspace.getLeaf("tab").setViewState({
      type: VIEW_TYPE,
      state: { file: file.path },
      active: true,
    });
  }
}

const isBoard = (file: unknown): file is TFile => file instanceof TFile && file.extension === "canvas";

class SnapshotModal extends FuzzySuggestModal<Snapshot> {
  constructor(app: App, private readonly items: Snapshot[], private readonly choose: (item: Snapshot) => void) {
    super(app);
    this.setPlaceholder("Choose a snapshot to restore. You can undo this.");
  }

  getItems(): Snapshot[] {
    return this.items;
  }

  getItemText(item: Snapshot): string {
    return item.at.toLocaleString();
  }

  onChooseItem(item: Snapshot): void {
    this.choose(item);
  }
}
