import { normalizePath, PluginSettingTab, Setting, type App, type Plugin } from "obsidian";
import { isObject } from "../core/canvas";

export interface Settings {
  unsortedFolder: string;
}

const DEFAULT_FOLDER = "Unsorted";

/** The vault root cannot serve as the Unsorted folder: every file would count as unsorted. */
const folderFrom = (value: unknown): string => {
  const path = typeof value === "string" ? normalizePath(value.trim()) : "";
  return path === "" || path === "/" ? DEFAULT_FOLDER : path;
};

export const readSettings = (data: unknown): Settings => ({
  unsortedFolder: folderFrom(isObject(data) ? data.unsortedFolder : undefined),
});

export class VisualBoardSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    plugin: Plugin,
    private readonly settings: Settings,
    private readonly changed: () => void,
  ) {
    super(app, plugin);
  }

  override display(): void {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName("Unsorted folder")
      .setDesc("New clippings and loose files wait here. Point Obsidian Web Clipper to the same folder.")
      .addText((text) =>
        text.setPlaceholder(DEFAULT_FOLDER).setValue(this.settings.unsortedFolder).onChange((value) => {
          this.settings.unsortedFolder = folderFrom(value);
          this.changed();
        }),
      );
  }
}
