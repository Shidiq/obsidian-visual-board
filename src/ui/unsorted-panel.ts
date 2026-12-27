import { Component, setIcon, type App, type TFile } from "obsidian";
import { createId } from "../core/model";
import { isImage } from "./card-content";

export interface UnsortedHost {
  folder(): string;
  /** Null when the folder does not exist. */
  files(): TFile[] | null;
  add(file: TFile): void;
  open(file: TFile): void;
  createFolder(): void;
}

const COLLAPSED_KEY = "visual-board:unsorted-collapsed";

/** Shows the Unsorted folder beside the board. The folder is the only source of truth. */
export class UnsortedPanel extends Component {
  private readonly el: HTMLElement;
  private readonly toggle: HTMLElement;
  private readonly title: HTMLElement;
  private readonly body: HTMLElement;

  constructor(parent: HTMLElement, private readonly app: App, private readonly host: UnsortedHost) {
    super();
    const titleId = `vb-unsorted-${createId()}`;
    this.el = parent.createEl("aside", { cls: "vb-unsorted", attr: { "aria-labelledby": titleId } });
    const header = this.el.createDiv("vb-unsorted-header");
    this.toggle = header.createEl("button", { cls: "clickable-icon" });
    this.title = header.createDiv({ cls: "vb-title", attr: { id: titleId } });
    this.body = this.el.createDiv("vb-unsorted-list");
  }

  override onload(): void {
    this.registerDomEvent(this.toggle, "click", () => { this.setCollapsed(!this.el.hasClass("is-collapsed")); });
    this.setCollapsed(this.app.loadLocalStorage(COLLAPSED_KEY) === true);
    this.refresh();
  }

  override onunload(): void {
    this.el.remove();
  }

  refresh(): void {
    const files = this.host.files();
    this.title.setText(`${this.host.folder()} (${files?.length ?? 0})`);
    this.body.empty();
    if (!files) {
      this.body.createEl("p", { cls: "vb-detail", text: "This folder does not exist yet." });
      const button = this.body.createEl("button", { text: "Create folder" });
      button.onclick = () => { this.host.createFolder(); };
      return;
    }
    if (files.length === 0) this.body.createEl("p", { cls: "vb-detail", text: "Nothing to sort." });
    for (const file of files) this.addItem(file);
  }

  private setCollapsed(collapsed: boolean): void {
    this.el.toggleClass("is-collapsed", collapsed);
    this.toggle.empty();
    setIcon(this.toggle, collapsed ? "inbox" : "panel-right-close");
    this.toggle.setAttribute("aria-label", collapsed ? "Show unsorted files" : "Hide unsorted files");
    this.toggle.setAttribute("aria-expanded", String(!collapsed));
    this.app.saveLocalStorage(COLLAPSED_KEY, collapsed ? true : null);
  }

  private addItem(file: TFile): void {
    const item = this.body.createDiv({ cls: "vb-unsorted-item", attr: { draggable: "true" } });
    if (isImage(file)) {
      item.createEl("img", { attr: { src: this.app.vault.getResourcePath(file), alt: "", loading: "lazy", draggable: "false" } });
    }
    item.createDiv({ cls: "vb-unsorted-name", text: file.extension === "md" ? file.basename : file.name });
    const add = item.createEl("button", { cls: "clickable-icon", attr: { "aria-label": `Add ${file.basename} to the board` } });
    setIcon(add, "plus");
    // The second click of a double click would add the file again.
    add.onclick = ({ detail }) => { if (detail < 2) this.host.add(file); };
    item.ondblclick = ({ target }) => { if (!add.contains(target as Node)) this.host.open(file); };
    item.ondragstart = ({ dataTransfer }) => {
      if (!dataTransfer) return;
      // The same address the file explorer uses, so the board needs one drop handler.
      const vault = encodeURIComponent(this.app.vault.getName());
      const url = `obsidian://open?vault=${vault}&file=${encodeURIComponent(file.path)}`;
      dataTransfer.setData("text/plain", url);
      dataTransfer.setData("text/uri-list", url);
      dataTransfer.effectAllowed = "copyMove";
    };
  }
}
