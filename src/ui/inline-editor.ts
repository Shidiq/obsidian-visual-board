import { Component, debounce } from "obsidian";
import { continueTask } from "../core/content";
import type { Rect } from "../core/geometry";
import { place } from "./board-renderer";

export interface EditorOptions {
  rect: Rect;
  value: string;
  label: string;
  /** Multi-line text is also committed while typing, so a crash loses little. */
  multiline: boolean;
  commit(value: string): void;
  /** The user is done, for example by clicking elsewhere. The owner must unload the editor. */
  done(): void;
}

const TYPING_PAUSE = 1000;

/** A text field laid over a card, label, or title. */
export class InlineEditor extends Component {
  readonly el: HTMLTextAreaElement;
  private readonly commitSoon = debounce(() => { this.commit(); }, TYPING_PAUSE, true);

  constructor(world: HTMLElement, private readonly options: EditorOptions) {
    super();
    this.el = world.createEl("textarea", { cls: "vb-editor", attr: { "aria-label": options.label, rows: 1 } });
    this.el.toggleClass("is-single-line", !options.multiline);
    this.el.value = options.value;
    this.move(options.rect);
  }

  override onload(): void {
    this.registerDomEvent(this.el, "blur", () => { this.options.done(); });
    this.registerDomEvent(this.el, "input", () => { if (this.options.multiline) this.commitSoon(); });
    this.registerDomEvent(this.el, "keydown", (event) => { this.onKeydown(event); });
    this.el.focus({ preventScroll: true });
    this.el.setSelectionRange(this.options.multiline ? this.el.value.length : 0, this.el.value.length);
  }

  override onunload(): void {
    this.commitSoon.cancel();
    this.el.remove();
  }

  move(rect: Rect): void {
    place(this.el, rect);
  }

  commit(): void {
    this.commitSoon.cancel();
    this.options.commit(this.el.value);
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.isComposing) return;
    if (!this.options.multiline || event.metaKey || event.ctrlKey) {
      event.preventDefault();
      this.options.done();
      return;
    }
    if (event.shiftKey || this.el.selectionStart !== this.el.selectionEnd) return;
    const next = continueTask(this.el.value, this.el.selectionStart);
    if (!next) return;
    event.preventDefault();
    this.el.value = next.text;
    this.el.setSelectionRange(next.caret, next.caret);
    this.commitSoon();
  }
}
