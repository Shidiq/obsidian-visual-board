import { isCanvasNode, type Board, type CanvasNode, type JsonObject } from "../core/canvas";
import { edgeCurve, type Rect } from "../core/geometry";
import { createId } from "../core/model";

interface NodeEntry {
  node: CanvasNode;
  el: HTMLElement;
}

interface EdgeEntry {
  edge: JsonObject;
  from: CanvasNode;
  to: CanvasNode;
  path: SVGPathElement;
  label: HTMLElement;
}

const PRESET_COLOR = /^[1-6]$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Keeps the DOM in step with a board. Boards are immutable, so unchanged items are skipped by reference. */
export class BoardRenderer {
  private readonly groupLayer: HTMLElement;
  private readonly edgeLayer: SVGSVGElement;
  private readonly labelLayer: HTMLElement;
  private readonly nodeLayer: HTMLElement;
  private readonly markerId = `vb-arrow-${createId()}`;
  private readonly nodes = new Map<string, NodeEntry>();
  private readonly edges = new Map<unknown, EdgeEntry>();

  constructor(world: HTMLElement) {
    this.groupLayer = world.createDiv("vb-layer");
    this.edgeLayer = world.createSvg("svg", "vb-edges");
    this.labelLayer = world.createDiv("vb-layer");
    this.nodeLayer = world.createDiv("vb-layer");
    this.edgeLayer.createSvg("defs").createSvg("marker", {
      attr: {
        id: this.markerId, viewBox: "0 0 10 10", refX: 9, refY: 5,
        markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse",
      },
    }).createSvg("path", { attr: { d: "M0 0L10 5L0 10z", fill: "context-stroke" } });
  }

  render(board: Board, selection: ReadonlySet<string>): void {
    const nodes = new Map(board.nodes.filter(isCanvasNode).map((node) => [node.id, node]));
    for (const [id, entry] of this.nodes) {
      if (nodes.get(id)?.type === entry.node.type) continue;
      entry.el.remove();
      this.nodes.delete(id);
    }
    let zIndex = 0;
    for (const [id, node] of nodes) {
      const entry = this.nodes.get(id) ?? this.createNode(node);
      if (entry.node !== node) {
        const moved = entry.node;
        entry.node = node;
        place(entry.el, node);
        if (!sameContent(moved, node)) fill(entry.el, node);
      }
      entry.el.style.zIndex = String(zIndex++);
      entry.el.toggleClass("is-selected", selection.has(id));
    }
    this.renderEdges(board.edges, nodes);
  }

  private createNode(node: CanvasNode): NodeEntry {
    const layer = node.type === "group" ? this.groupLayer : this.nodeLayer;
    const el = layer.createDiv({ cls: "vb-node", attr: { "data-id": node.id, "data-type": node.type } });
    place(el, node);
    fill(el, node);
    const entry = { node, el };
    this.nodes.set(node.id, entry);
    return entry;
  }

  private renderEdges(edges: JsonObject[], nodes: ReadonlyMap<unknown, CanvasNode>): void {
    const seen = new Set<unknown>();
    for (const edge of edges) {
      const from = nodes.get(edge.fromNode);
      const to = nodes.get(edge.toNode);
      if (!from || !to) continue;
      seen.add(edge.id);
      const old = this.edges.get(edge.id);
      if (old?.edge === edge && old.from === from && old.to === to) continue;
      const entry = {
        edge, from, to,
        path: old?.path ?? this.edgeLayer.createSvg("path", "vb-edge"),
        label: old?.label ?? this.labelLayer.createDiv("vb-edge-label"),
      };
      this.edges.set(edge.id, entry);
      this.drawEdge(entry);
    }
    for (const [id, { path, label }] of this.edges) {
      if (seen.has(id)) continue;
      path.remove();
      label.remove();
      this.edges.delete(id);
    }
  }

  private drawEdge({ edge, from, to, path, label }: EdgeEntry): void {
    const curve = edgeCurve(from, edge.fromSide, to, edge.toSide);
    const marker = `url(#${this.markerId})`;
    path.setAttribute("d", curve.path);
    path.setAttribute("marker-start", edge.fromEnd === "arrow" ? marker : "none");
    path.setAttribute("marker-end", (edge.toEnd ?? "arrow") === "arrow" ? marker : "none");
    setColor(path, edge.color);
    label.setText(typeof edge.label === "string" ? edge.label : "");
    label.style.transform = `translate(${curve.middle.x}px, ${curve.middle.y}px) translate(-50%, -50%)`;
  }
}

export function place(el: HTMLElement, rect: Rect): void {
  el.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${rect.height}px`;
}

const sameContent = (a: CanvasNode, b: CanvasNode) =>
  a.color === b.color && a.text === b.text && a.file === b.file && a.url === b.url && a.label === b.label;

function setColor(el: HTMLElement | SVGElement, color: unknown): void {
  const value = typeof color !== "string" ? null
    : PRESET_COLOR.test(color) ? `var(--canvas-color-${color})`
    : HEX_COLOR.test(color) ? color
    : null;
  if (value) el.style.setProperty("--vb-accent", value);
  else el.style.removeProperty("--vb-accent");
}

const asText = (value: unknown) => (typeof value === "string" ? value : "");

function fill(el: HTMLElement, node: CanvasNode): void {
  setColor(el, node.color);
  el.toggleClass("has-color", el.style.getPropertyValue("--vb-accent") !== "");
  el.empty();
  switch (node.type) {
    case "group":
      el.createDiv({ cls: "vb-group-label", text: asText(node.label) });
      break;
    case "text":
      el.createDiv({ cls: "vb-content", text: asText(node.text) });
      break;
    case "file": {
      const path = asText(node.file);
      el.createDiv({ cls: "vb-title", text: path.slice(path.lastIndexOf("/") + 1).replace(/\.(md|canvas)$/, "") });
      el.createDiv({ cls: "vb-detail", text: path });
      break;
    }
    case "link":
      el.createDiv({ cls: "vb-detail", text: asText(node.url) });
      break;
    default:
      el.createDiv({ cls: "vb-detail", text: `Unsupported card type: ${node.type}` });
  }
}
