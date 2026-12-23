import { SuggestModal, type App } from "obsidian";
import { searchEntries, type SearchEntry } from "../core/nesting";
import { baseName } from "../core/paths";

const CONTEXT = 40;

export class SearchModal extends SuggestModal<SearchEntry> {
  constructor(app: App, private readonly entries: SearchEntry[], private readonly choose: (entry: SearchEntry) => void) {
    super(app);
    this.setPlaceholder("Search this board and the boards inside it");
    this.emptyStateText = "Nothing found.";
  }

  getSuggestions(query: string): SearchEntry[] {
    return searchEntries(this.entries, query);
  }

  renderSuggestion(entry: SearchEntry, el: HTMLElement): void {
    if (entry.title) el.createDiv({ text: entry.title });
    const excerpt = this.excerpt(entry.text);
    if (excerpt) el.createDiv({ cls: entry.title ? "vb-detail" : "", text: excerpt });
    el.createDiv({ cls: "vb-search-board", text: [...entry.trail, entry.board].map(baseName).join(" / ") });
  }

  onChooseSuggestion(entry: SearchEntry): void {
    this.choose(entry);
  }

  /** The text around the first match. */
  private excerpt(text: string): string {
    const flat = text.replace(/\s+/g, " ").trim();
    const [word = ""] = this.inputEl.value.toLowerCase().trim().split(/\s+/);
    const start = Math.max(0, flat.toLowerCase().indexOf(word) - CONTEXT);
    const end = start + 3 * CONTEXT;
    return (start > 0 ? "…" : "") + flat.slice(start, end) + (end < flat.length ? "…" : "");
  }
}
