import {
  Component, getFrontMatterInfo, MarkdownRenderer, resolveSubpath, setIcon, type App, type TFile,
} from "obsidian";
import type { CanvasNode, JsonObject } from "../core/canvas";
import { isColumn } from "../core/columns";
import { isWebUrl, linkTitle } from "../core/content";

const IMAGE = /^(avif|bmp|gif|jpe?g|png|svg|webp)$/i;
const PRESET_COLOR = /^[1-6]$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export const isImage = (file: TFile): boolean => IMAGE.test(file.extension);

const asText = (value: unknown) => (typeof value === "string" ? value : "");

export function setColor(el: HTMLElement | SVGElement, color: unknown): void {
  const value = typeof color !== "string" ? null
    : PRESET_COLOR.test(color) ? `var(--canvas-color-${color})`
    : HEX_COLOR.test(color) ? color
    : null;
  if (value) el.style.setProperty("--vb-accent", value);
  else el.style.removeProperty("--vb-accent");
  el.toggleClass("has-color", value !== null);
}

const CONTENT_FIELDS = ["color", "text", "file", "subpath", "url", "label", "visualBoardTitle", "visualBoardColumn"];

export const sameContent = (a: JsonObject, b: JsonObject): boolean =>
  CONTENT_FIELDS.every((field) => a[field] === b[field]);

/** Fills card elements. Each card gets its own component, so embeds are released with it. */
export class CardContent extends Component {
  constructor(
    private readonly app: App,
    /** Wikilinks in text cards resolve relative to the board. */
    readonly boardPath: () => string,
  ) {
    super();
  }

  fill(el: HTMLElement, node: CanvasNode): Component {
    const card = this.addChild(new Component());
    el.empty();
    setColor(el, node.color);
    el.toggleClass("is-column", isColumn(node));
    switch (node.type) {
      case "group":
        el.createDiv({ cls: "vb-group-label", text: asText(node.label) });
        break;
      case "text":
        void this.renderMarkdown(el, asText(node.text), this.boardPath(), card);
        break;
      case "file":
        void this.fillFile(el, node, card);
        break;
      case "link": {
        el.createDiv({ cls: "vb-title", text: linkTitle(node) });
        const url = asText(node.url);
        if (isWebUrl(url)) {
          el.createEl("a", { cls: "vb-detail external-link", text: url, href: url, attr: { target: "_blank", rel: "noopener", tabindex: -1 } });
        } else el.createDiv({ cls: "vb-detail", text: url });
        break;
      }
      default:
        el.createDiv({ cls: "vb-detail", text: `Unsupported card type: ${node.type}` });
    }
    return card;
  }

  private async fillFile(el: HTMLElement, node: CanvasNode, card: Component): Promise<void> {
    const path = asText(node.file);
    const file = this.app.vault.getFileByPath(path);
    if (!file) {
      el.createDiv({ cls: "vb-title", text: path.slice(path.lastIndexOf("/") + 1) });
      el.createDiv({ cls: "vb-detail", text: `File not found: ${path}` });
      return;
    }
    if (isImage(file)) {
      el.createEl("img", { cls: "vb-image", attr: { src: this.app.vault.getResourcePath(file), alt: file.basename } });
      return;
    }
    const title = el.createDiv("vb-title");
    if (file.extension === "canvas") setIcon(title.createSpan("vb-icon"), "layout-template");
    title.appendText(file.extension === "md" || file.extension === "canvas" ? file.basename : file.name);
    if (file.extension !== "md") return;

    const state = { removed: false };
    card.register(() => { state.removed = true; });
    const text = await this.app.vault.cachedRead(file);
    if (!state.removed) await this.renderMarkdown(el, this.excerpt(file, text, asText(node.subpath)), path, card);
  }

  private excerpt(file: TFile, text: string, subpath: string): string {
    const cache = subpath ? this.app.metadataCache.getFileCache(file) : null;
    const range = cache && resolveSubpath(cache, subpath);
    if (range) return text.slice(range.start.offset, range.end?.offset);
    return text.slice(getFrontMatterInfo(text).contentStart);
  }

  private async renderMarkdown(el: HTMLElement, text: string, source: string, card: Component): Promise<void> {
    const body = el.createDiv("vb-content markdown-rendered");
    // Tab moves between cards; stops inside hundreds of cards would make the toolbars unreachable.
    body.tabIndex = -1;
    await MarkdownRenderer.render(this.app, text, body, source, card);
    for (const el of body.querySelectorAll<HTMLElement>("a, button, input, summary, [tabindex]")) el.tabIndex = -1;
  }
}
