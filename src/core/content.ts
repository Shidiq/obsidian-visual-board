import type { JsonObject } from "./canvas";

const TASK = /^((?:\s*>)*\s*(?:[-*+]|\d+[.)])\s+\[)(.)(\]\s)/;
const FENCE = /^\s*(`{3,}|~{3,})/;

/** Toggles the nth checkbox, counted the way they appear in the rendered card. */
export function toggleTask(text: string, index: number): string {
  let fence: string | null = null;
  let seen = 0;
  return text
    .split("\n")
    .map((line) => {
      const marker = FENCE.exec(line)?.[1];
      if (marker) {
        if (fence === null) fence = marker;
        else if (marker.startsWith(fence)) fence = null;
        return line;
      }
      if (fence !== null || !TASK.test(line) || seen++ !== index) return line;
      return line.replace(TASK, (_match, start: string, state: string, end: string) =>
        start + (state === " " ? "x" : " ") + end,
      );
    })
    .join("\n");
}

/** What pressing Enter does on a task line, or null for the default behaviour. */
export function continueTask(text: string, caret: number): { text: string; caret: number } | null {
  const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
  const line = text.slice(lineStart, caret);
  const task = TASK.exec(line);
  if (!task) return null;
  if (task[0].length === line.length) {
    return { text: text.slice(0, lineStart) + text.slice(caret), caret: lineStart };
  }
  const next = `\n${task[1] ?? ""} ] `;
  return { text: text.slice(0, caret) + next + text.slice(caret), caret: caret + next.length };
}

export interface Link {
  url: string;
  title?: string;
}

export const isWebUrl = (value: unknown): value is string =>
  typeof value === "string" && /^https?:\/\/\S+$/i.test(value) && URL.canParse(value);

export function parseLink(clipboard: string): Link | null {
  const text = clipboard.trim();
  if (isWebUrl(text)) return { url: text };
  const [, title, url] = /^\[([^\]\n]+)\]\((\S+)\)$/.exec(text) ?? [];
  return title && isWebUrl(url) ? { url, title } : null;
}

export function linkTitle(node: JsonObject): string {
  if (typeof node.visualBoardTitle === "string" && node.visualBoardTitle) return node.visualBoardTitle;
  if (isWebUrl(node.url)) return new URL(node.url).hostname.replace(/^www\./, "");
  return typeof node.url === "string" ? node.url : "";
}

/** The file explorer drags one obsidian:// address per line. Markdown files come without extension. */
export function parseDroppedFiles(text: string, vaultName: string): string[] {
  return text.split("\n").flatMap((line) => {
    if (!line.startsWith("obsidian://open?")) return [];
    const params = new URL(line).searchParams;
    const file = params.get("file");
    return file && params.get("vault") === vaultName ? [file] : [];
  });
}
