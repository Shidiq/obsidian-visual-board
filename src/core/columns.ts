import { isCanvasNode, type Board, type CanvasNode } from "./canvas";
import { center, contains, type Rect } from "./geometry";

export const COLUMN = { width: 300, minHeight: 120, padding: 16, gap: 12 } as const;

export const isColumn = (node: CanvasNode): boolean => node.type === "group" && node.visualBoardColumn === true;

/** Columns collect what is dropped mostly inside them; plain groups follow native Canvas. */
export function isMember(group: CanvasNode, node: CanvasNode): boolean {
  if (!isColumn(group)) return contains(group, node);
  return node.type !== "group" && contains(group, { ...center(node), width: 0, height: 0 });
}

/**
 * Stacks the members of every column by vertical position and fits the column height.
 * Floating nodes are being dragged: they keep their place in the order, but are not moved.
 */
export function layoutColumns(board: Board, floating: ReadonlySet<string> = new Set()): Board {
  const nodes = board.nodes.filter(isCanvasNode);
  const columns = nodes.filter(isColumn);
  if (columns.length === 0) return board;

  const members = new Map<CanvasNode, CanvasNode[]>(columns.map((column) => [column, []]));
  for (const node of nodes) {
    const column = columns.findLast((candidate) => isMember(candidate, node));
    if (column) members.get(column)?.push(node);
  }

  const { padding, gap, minHeight } = COLUMN;
  const placed = new Map<unknown, Partial<Rect>>();
  for (const [column, cards] of members) {
    cards.sort((a, b) => center(a).y - center(b).y);
    let y = column.y + padding;
    for (const card of cards) {
      if (!floating.has(card.id)) placed.set(card, { x: column.x + padding, y, width: column.width - 2 * padding });
      y += card.height + gap;
    }
    const height = cards.length === 0 ? minHeight : y - gap + padding - column.y;
    placed.set(column, { height: Math.max(minHeight, height) });
  }
  return {
    ...board,
    nodes: board.nodes.map((node) => {
      const rect = placed.get(node);
      return rect && Object.entries(rect).some(([key, value]) => node[key] !== value) ? { ...node, ...rect } : node;
    }),
  };
}
