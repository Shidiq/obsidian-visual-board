import { FileView, Plugin, TFile, WorkspaceLeaf } from "obsidian";

const VIEW_TYPE = "visual-board-spike";

class SpikeView extends FileView {
  getViewType(): string {
    return VIEW_TYPE;
  }

  canAcceptExtension(extension: string): boolean {
    return extension === "canvas";
  }

  async onLoadFile(file: TFile): Promise<void> {
    const raw = await this.app.vault.read(file);
    const nodes = (JSON.parse(raw) as { nodes?: unknown[] }).nodes ?? [];
    this.contentEl.empty();
    this.contentEl.createEl("p", {
      cls: "vb-spike-status",
      text: `Visual Board spike: ${file.path}, ${nodes.length} nodes`,
    });
  }

  async onUnloadFile(): Promise<void> {
    this.contentEl.empty();
  }
}

export default class SpikePlugin extends Plugin {
  async onload(): Promise<void> {
    // registerExtensions is deliberately not called: that is what the spike verifies.
    this.registerView(VIEW_TYPE, (leaf: WorkspaceLeaf) => new SpikeView(leaf));

    this.addCommand({
      id: "open-as-visual-board",
      name: "Open as Visual Board",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (file?.extension !== "canvas") return false;
        if (!checking) void this.open(file);
        return true;
      },
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile) || file.extension !== "canvas") return;
        menu.addItem((item) =>
          item.setTitle("Open as Visual Board").onClick(() => void this.open(file)),
        );
      }),
    );
  }

  private async open(file: TFile): Promise<void> {
    await this.app.workspace.getLeaf("tab").setViewState({
      type: VIEW_TYPE,
      state: { file: file.path },
      active: true,
    });
  }
}
