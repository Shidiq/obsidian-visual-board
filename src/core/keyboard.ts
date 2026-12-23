import { isCanvasNode, type Board, type CanvasNode } from "./canvas";
import { isColumn, isMember, layoutColumns } from "./columns";
import { linkTitle } from "./content";
import { center, type Point } from "./geometry";
import { updateNodes, withGroupMembers } from "./model";
import { baseName } from "./paths";

const COLUMN_EXIT_GAP = 20;

/** The next card in reading order: top to bottom, then left to right. Null at either end. */
export function nextCard(board: Board, id: string, backwards: boolean): string | null {
  const ids = board.nodes.filter(isCanvasNode).sort((a, b) => a.y - b.y || a.x - b.x).map((node) => node.id);
  return ids[ids.indexOf(id) + (backwards ? -1 : 1)] ?? null;
}

export function nearestCard(board: Board, point: Point): string | null {
  const distance = (node: CanvasNode) => Math.hypot(center(node).x - point.x, center(node).y - point.y);
  const [nearest] = board.nodes.filter(isCanvasNode).sort((a, b) => distance(a) - distance(b));
  return nearest?.id ?? null;
}

/** Moves cards by a distance. A lone card in a column trades places vertically and leaves sideways. */
export function nudge(board: Board, ids: ReadonlySet<string>, dx: number, dy: number): Board {
  const nodes = board.nodes.filter(isCanvasNode);
  const card = ids.size === 1 ? nodes.find((node) => ids.has(node.id)) : undefined;
  const column = card && nodes.findLast((node) => isColumn(node) && isMember(node, card));
  if (!card || !column) {
    const moving = withGroupMembers(board, ids);
    return layoutColumns(updateNodes(board, moving, (node) => ({ x: node.x + dx, y: node.y + dy })));
  }
  if (dx !== 0) {
    const x = dx > 0 ? column.x + column.width + COLUMN_EXIT_GAP : column.x - card.width - COLUMN_EXIT_GAP;
    return layoutColumns(updateNodes(board, ids, () => ({ x })));
  }
  const cards = nodes.filter((node) => isMember(column, node)).sort((a, b) => center(a).y - center(b).y);
  const neighbour = cards[cards.indexOf(card) + Math.sign(dy)];
  if (!neighbour) return board;
  // Just past the neighbour's centre, which is what decides the order.
  const y = center(neighbour).y + Math.sign(dy) - card.height / 2;
  return layoutColumns(updateNodes(board, ids, () => ({ y })));
}

export function describeNode(node: CanvasNode): string {
  switch (node.type) {
    case "text": {
      const text = typeof node.text === "string" ? node.text : "";
      const plain = text.replace(/\[[^\]]\]/g, " ").replace(/[#*_`>[\]-]/g, " ").replace(/\s+/g, " ").trim();
      return `Text card: ${plain.slice(0, 100) || "empty"}`;
    }
    case "group":
      return `${isColumn(node) ? "Column" : "Group"}: ${typeof node.label === "string" ? node.label : "untitled"}`;
    case "link":
      return `Link: ${linkTitle(node)}`;
    case "file": {
      const path = typeof node.file === "string" ? node.file : "";
      const kind = path.endsWith(".md") ? "Note" : path.endsWith(".canvas") ? "Board" : "File";
      return `${kind}: ${baseName(path)}`;
    }
    default:
      return "Unsupported card";
  }
}
