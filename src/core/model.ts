import { isCanvasNode, type Board, type CanvasNode, type JsonObject } from "./canvas";
import { COLUMN, isColumn, isMember } from "./columns";
import { resizeRect, type Handle, type Point, type Side, type Size } from "./geometry";

/** Every function returns a new board and leaves its input untouched, which undo relies on. */

export function createId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Merges a patch; a field set to undefined is removed. */
const merge = (item: JsonObject, patch: JsonObject): JsonObject =>
  Object.fromEntries(Object.entries({ ...item, ...patch }).filter(([, value]) => value !== undefined));

export const newNode = (type: string, at: Point, size: Size, fields: JsonObject): CanvasNode => ({
  id: createId(),
  type,
  ...fields,
  x: Math.round(at.x),
  y: Math.round(at.y),
  width: size.width,
  height: size.height,
});

export const addNodes = (board: Board, nodes: CanvasNode[]): Board => ({
  ...board,
  nodes: [...board.nodes, ...nodes],
});

export function updateNodes(
  board: Board,
  ids: Iterable<string>,
  patch: (node: CanvasNode) => Partial<CanvasNode>,
): Board {
  const targets = new Set<unknown>(ids);
  return {
    ...board,
    nodes: board.nodes.map((node) =>
      targets.has(node.id) && isCanvasNode(node) ? merge(node, patch(node)) : node,
    ),
  };
}

/** Like native Canvas: a group carries the nodes inside it. */
export function withGroupMembers(board: Board, ids: Iterable<string>): Set<string> {
  const selected = new Set(ids);
  const nodes = board.nodes.filter(isCanvasNode);
  const groups = nodes.filter((node) => node.type === "group" && selected.has(node.id));
  const members = nodes.filter((node) => groups.some((group) => isMember(group, node)));
  return new Set([...selected, ...members.map((node) => node.id)]);
}

/** A column keeps its cards however narrow it gets. Its height follows from them. */
export function resizeNode(board: Board, id: string, handle: Handle, dx: number, dy: number): Board {
  const node = board.nodes.filter(isCanvasNode).find((candidate) => candidate.id === id);
  if (!node) return board;
  const rect = resizeRect(node, handle, dx, isColumn(node) ? 0 : dy);
  const resized = updateNodes(board, [id], () => ({ ...rect }));
  if (!isColumn(node)) return resized;
  const members = withGroupMembers(board, [id]);
  members.delete(id);
  return updateNodes(resized, members, () => ({ x: rect.x + COLUMN.padding, width: rect.width - 2 * COLUMN.padding }));
}

export function renameFileNodes(board: Board, renames: ReadonlyMap<unknown, string>): Board {
  if (!board.nodes.some((node) => renames.has(node.file))) return board;
  return {
    ...board,
    nodes: board.nodes.map((node) => {
      const file = renames.get(node.file);
      return file === undefined ? node : { ...node, file };
    }),
  };
}

export function removeNodes(board: Board, ids: Iterable<string>): Board {
  const targets = new Set<unknown>(ids);
  return {
    ...board,
    nodes: board.nodes.filter((node) => !targets.has(node.id)),
    edges: board.edges.filter((edge) => !targets.has(edge.fromNode) && !targets.has(edge.toNode)),
  };
}

export function duplicateNodes(
  board: Board,
  ids: Iterable<string>,
  dx: number,
  dy: number,
): { board: Board; ids: string[] } {
  const targets = new Set<unknown>(ids);
  const newIds = new Map<unknown, string>();
  const nodes = board.nodes
    .filter(isCanvasNode)
    .filter((node) => targets.has(node.id))
    .map((node) => {
      const id = createId();
      newIds.set(node.id, id);
      return { ...node, id, x: node.x + dx, y: node.y + dy };
    });
  const edges = board.edges
    .filter((edge) => newIds.has(edge.fromNode) && newIds.has(edge.toNode))
    .map((edge) => ({
      ...edge,
      id: createId(),
      fromNode: newIds.get(edge.fromNode),
      toNode: newIds.get(edge.toNode),
    }));
  return {
    board: { ...board, nodes: [...board.nodes, ...nodes], edges: [...board.edges, ...edges] },
    ids: [...newIds.values()],
  };
}

/** Sides are optional in JSON Canvas, but native Canvas fills them in and rewrites the file. */
export interface NewEdge extends JsonObject {
  id: string;
  fromNode: string;
  fromSide: Side;
  toNode: string;
  toSide: Side;
}

export const addEdge = (board: Board, edge: NewEdge): Board => ({ ...board, edges: [...board.edges, edge] });

export function updateEdges(board: Board, ids: Iterable<string>, patch: JsonObject): Board {
  const targets = new Set<unknown>(ids);
  return {
    ...board,
    edges: board.edges.map((edge) => (targets.has(edge.id) ? merge(edge, patch) : edge)),
  };
}

export function removeEdges(board: Board, ids: Iterable<string>): Board {
  const targets = new Set<unknown>(ids);
  return { ...board, edges: board.edges.filter((edge) => !targets.has(edge.id)) };
}
