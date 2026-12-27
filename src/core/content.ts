import type { JsonObject } from "./canvas";

const TASK = /^((?:\s*>)*\s*(?:(?:[-*+]|\d+[.)])\s+)+\[)(.)(\]\s)/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const QUOTE = /^(?:\s*>)+ ?/;
/** Backticks later on the line make it inline code instead. */
const FENCE = /^\s*(`{3,}(?!.*`)|~{3,})/;
const FENCE_END = /^\s*(`{3,}|~{3,})\s*$/;

/** Toggles the nth checkbox, counted the way they appear in the rendered card. */
export function toggleTask(text: string, index: number): string {
  const lines = text.split("\n");
  const line = taskLines(lines)[index];
  if (line === undefined) return text;
  return lines
    .with(line, (lines[line] ?? "").replace(TASK, (_match, start: string, state: string, end: string) =>
      start + (state === " " ? "x" : " ") + end,
    ))
    .join("\n");
}

/** The lines Obsidian renders as a checkbox: not those in code blocks or comments. */
function taskLines(lines: string[]): number[] {
  const found: number[] = [];
  let fence: string | null = null;
  let commentEnd: string | null = null;
  let inList = false;
  let afterBlank = true;
  lines.forEach((line, index) => {
    const body = line.replace(QUOTE, "");
    if (fence !== null) {
      if (FENCE_END.exec(body)?.[1]?.startsWith(fence)) fence = null;
      return;
    }
    if (commentEnd !== null) {
      if (line.includes(commentEnd)) commentEnd = null;
      return;
    }
    fence = FENCE.exec(body)?.[1] ?? null;
    if (fence !== null) return;
    if (body.trim() === "") {
      afterBlank = true;
      return;
    }
    const indented = /^ {0,3}(?:\t| {4})/.test(body);
    if (LIST_ITEM.test(body) && !indented) inList = true;
    else if (/^#{1,6}\s/.test(body) || (afterBlank && /^\S/.test(body))) inList = false;
    afterBlank = false;
    // Outside a list, indented text is code.
    if (TASK.test(line) && (inList || !indented)) found.push(index);
    const end = line.split("%%").length % 2 === 0 ? "%%" : line.lastIndexOf("<!--") > line.lastIndexOf("-->") ? "-->" : null;
    if (end !== null && lines.some((later, i) => i > index && later.includes(end))) commentEnd = end;
  });
  return found;
}

/** What pressing Enter does on a task line, or null for the default behaviour. */
export function continueTask(text: string, caret: number): { text: string; caret: number } | null {
  const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
  const line = text.slice(lineStart, caret);
  const task = TASK.exec(line);
  if (!task) return null;
  const isEmpty = task[0].length === line.length && /^\s*(?:\n|$)/.test(text.slice(caret));
  if (isEmpty) {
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
