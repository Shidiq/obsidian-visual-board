import type { Board, JsonObject } from "./canvas";
import { linkTitle } from "./content";
import { baseName } from "./paths";

export const isBoardPath = (path: unknown): path is string => typeof path === "string" && path.endsWith(".canvas");

/** The breadcrumb trail after opening a board from another one. Going to an ancestor goes back up. */
export function enterBoard(trail: readonly string[], current: string, target: string): string[] {
  const path = [...trail, current];
  const known = path.indexOf(target);
  return known < 0 ? path : path.slice(0, known);
}

/** One searchable card or edge label, and how to get to it. */
export interface SearchEntry {
  board: string;
  trail: string[];
  /** The nodes to bring into view. */
  focus: string[];
  title: string;
  text: string;
}

export interface SearchSource {
  /** Null when the board is missing or broken. */
  board(path: string): Promise<Board | null>;
  note(path: string): Promise<string>;
}

/** Lists everything searchable on a board and the boards below it. Each board is visited once. */
export async function collectEntries(root: string, rootBoard: Board, source: SearchSource): Promise<SearchEntry[]> {
  const entries: SearchEntry[] = [];
  const seen = new Set([root]);
  const queue: { path: string; trail: string[]; board: Board | null }[] = [{ path: root, trail: [], board: rootBoard }];
  for (const { path, trail, board } of queue) {
    if (!board) continue;
    for (const node of board.nodes) {
      const content = await nodeContent(node, source);
      if (content && typeof node.id === "string") entries.push({ board: path, trail, focus: [node.id], ...content });
      if (node.type === "file" && isBoardPath(node.file) && !seen.has(node.file)) {
        seen.add(node.file);
        queue.push({ path: node.file, trail: [...trail, path], board: await source.board(node.file) });
      }
    }
    for (const { fromNode, toNode, label } of board.edges) {
      if (typeof label !== "string" || typeof fromNode !== "string" || typeof toNode !== "string") continue;
      entries.push({ board: path, trail, focus: [fromNode, toNode], title: "", text: label });
    }
  }
  return entries;
}

async function nodeContent(node: JsonObject, source: SearchSource): Promise<{ title: string; text: string } | null> {
  if (node.type === "text" && typeof node.text === "string") return { title: "", text: node.text };
  if (node.type === "group" && typeof node.label === "string") return { title: node.label, text: "" };
  if (node.type === "link" && typeof node.url === "string") return { title: linkTitle(node), text: node.url };
  if (node.type === "file" && typeof node.file === "string") {
    return { title: baseName(node.file), text: node.file.endsWith(".md") ? await source.note(node.file) : "" };
  }
  return null;
}

/** Entries that contain every word of the query, in board order. */
export function searchEntries(entries: SearchEntry[], query: string): SearchEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return entries.filter(({ title, text }) => {
    const content = `${title}\n${text}`.toLowerCase();
    return words.every((word) => content.includes(word));
  });
}
