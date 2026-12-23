import { Modal, Setting, type App } from "obsidian";

/** Characters that break file names or wikilinks on at least one platform. */
const FORBIDDEN = /[\\/:*?"<>|#^[\]]/;

export class NameModal extends Modal {
  private name = "";

  constructor(app: App, private readonly heading: string, private readonly submit: (name: string) => void) {
    super(app);
  }

  override onOpen(): void {
    this.setTitle(this.heading);
    const error = createEl("p", { cls: "vb-form-error", attr: { role: "alert" } });
    const create = () => {
      const name = this.name.trim();
      const problem = !name ? "Enter a name."
        : FORBIDDEN.test(name) || name.startsWith(".") ? "A name cannot start with a dot or contain \\ / : * ? \" < > | # ^ [ ]"
        : "";
      error.setText(problem);
      if (problem) return;
      this.close();
      this.submit(name);
    };
    new Setting(this.contentEl).setName("Name").addText((text) => {
      text.onChange((value) => { this.name = value; });
      text.inputEl.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        create();
      });
    });
    this.contentEl.append(error);
    new Setting(this.contentEl).addButton((button) => button.setButtonText("Create").setCta().onClick(create));
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
