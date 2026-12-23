export type JsonObject = Record<string, unknown>;

/** The raw JSON Canvas document. Anything we do not understand stays in place. */
export interface Board extends JsonObject {
  nodes: JsonObject[];
  edges: JsonObject[];
}

export interface CanvasNode extends JsonObject {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ParseResult = { ok: true; board: Board } | { ok: false; error: string };

export const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Nodes that fail this check are preserved on disk but cannot be shown or edited. */
export function isCanvasNode(node: JsonObject): node is CanvasNode {
  return (
    typeof node.id === "string" &&
    typeof node.type === "string" &&
    [node.x, node.y, node.width, node.height].every(Number.isFinite)
  );
}

export function parseBoard(text: string): ParseResult {
  // Native Canvas creates new boards as zero-byte files.
  if (text === "") return { ok: true, board: { nodes: [], edges: [] } };
  try {
    const root: unknown = JSON.parse(text);
    if (!isObject(root)) throw new Error("The file does not contain a JSON object");
    return {
      ok: true,
      board: { ...root, nodes: readItems(root, "nodes"), edges: readItems(root, "edges") },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function readItems(root: JsonObject, key: "nodes" | "edges"): JsonObject[] {
  const items = root[key] === undefined ? [] : root[key];
  if (!Array.isArray(items)) throw new Error(`"${key}" is not a list`);
  const ids = new Set<unknown>();
  return items.map((item: unknown, index) => {
    if (!isObject(item)) throw new Error(`${key}[${index}] is not an object`);
    // Edits address items by id, so a duplicate could change or delete the wrong one.
    if (item.id !== undefined && ids.has(item.id)) {
      throw new Error(`${key}[${index}] repeats the id ${JSON.stringify(item.id)}`);
    }
    ids.add(item.id);
    return item;
  });
}

/** Matches native Canvas byte for byte, so the two do not rewrite each other's files. */
export function serializeBoard(board: Board): string {
  return format(board, "");
}

function format(value: unknown, indent: string): string {
  // Native Canvas also counts null as nested, hence typeof instead of isObject.
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  if (!Object.values(value).some((child) => typeof child === "object")) return JSON.stringify(value);
  const inner = `${indent}\t`;
  const isList = Array.isArray(value);
  const lines = Object.entries(value).map(
    ([key, child]) => inner + (isList ? "" : `${JSON.stringify(key)}:`) + format(child, inner),
  );
  const body = `\n${lines.join(",\n")}\n${indent}`;
  return isList ? `[${body}]` : `{${body}}`;
}

/** Key order is irrelevant; list order is not, because it sets the z-index. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = Object.entries(a);
  return (
    left.length === Object.keys(b).length &&
    left.every(([key, value]) => Object.hasOwn(b, key) && jsonEqual(value, (b as JsonObject)[key]))
  );
}
