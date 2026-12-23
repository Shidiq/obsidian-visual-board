import { isCanvasNode, type Board, type CanvasNode, type JsonObject } from "./canvas";

/** Every function returns a new board and leaves its input untouched, which undo relies on. */

export function createId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Merges a patch; a field set to undefined is removed. */
const merge = (item: JsonObject, patch: JsonObject): JsonObject =>
  Object.fromEntries(Object.entries({ ...item, ...patch }).filter(([, value]) => value !== undefined));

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

export type Side = "top" | "right" | "bottom" | "left";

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
