import { parseBoard, type Board } from "../src/core/canvas";

export function mustParse(text: string): Board {
  const result = parseBoard(text);
  if (!result.ok) throw new Error(result.error);
  return result.board;
}

export const textNode = (id: string, x = 0, y = 0) => ({
  id, type: "text", x, y, width: 100, height: 50, text: id,
});

export const boardOf = (...ids: string[]): Board => ({
  nodes: ids.map((id) => textNode(id)),
  edges: [],
});
