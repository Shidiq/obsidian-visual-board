import type { Component } from "obsidian";
import { isCanvasNode, type Board, type CanvasNode, type JsonObject } from "../core/canvas";
import { edgeCurve, type Point, type Rect } from "../core/geometry";
import { createId } from "../core/model";
import { sameContent, setColor, type CardContent } from "./card-content";

interface NodeEntry {
  node: CanvasNode;
  el: HTMLElement;
  content: Component;
}

interface EdgeEntry {
  edge: JsonObject;
  from: CanvasNode;
  to: CanvasNode;
  /** Wide and invisible, to make the thin line easy to click. */
  hit: SVGPathElement;
  path: SVGPathElement;
  label: HTMLElement;
}

export interface Selection {
  nodes: ReadonlySet<string>;
  edge: string | null;
}

/** Keeps the DOM in step with a board. Boards are immutable, so unchanged items are skipped by reference. */
export class BoardRenderer {
  private readonly groupLayer: HTMLElement;
  private readonly edgeLayer: SVGSVGElement;
  private readonly labelLayer: HTMLElement;
  private readonly nodeLayer: HTMLElement;
  private readonly draft: SVGPathElement;
  private readonly marker = `vb-arrow-${createId()}`;
  private readonly nodes = new Map<string, NodeEntry>();
  private readonly edges = new Map<string, EdgeEntry>();

  constructor(world: HTMLElement, private readonly content: CardContent) {
    this.groupLayer = world.createDiv("vb-layer");
    this.edgeLayer = world.createSvg("svg", "vb-edges");
    this.labelLayer = world.createDiv("vb-layer");
    this.nodeLayer = world.createDiv("vb-layer");
    this.edgeLayer.createSvg("defs").createSvg("marker", {
      attr: {
        id: this.marker, viewBox: "0 0 10 10", refX: 9, refY: 5,
        markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse",
      },
    }).createSvg("path", { attr: { d: "M0 0L10 5L0 10z", fill: "context-stroke" } });
    this.draft = this.edgeLayer.createSvg("path", {
      cls: ["vb-edge", "is-selected"], attr: { "marker-end": `url(#${this.marker})` },
    });
  }

  render(board: Board, selection: Selection): void {
    const nodes = new Map(board.nodes.filter(isCanvasNode).map((node) => [node.id, node]));
    for (const [id, entry] of this.nodes) {
      if (nodes.get(id)?.type === entry.node.type) continue;
      this.content.removeChild(entry.content);
      entry.el.remove();
      this.nodes.delete(id);
    }
    let zIndex = 0;
    for (const [id, node] of nodes) {
      const entry = this.nodes.get(id) ?? this.createNode(node);
      if (entry.node !== node) {
        const old = entry.node;
        entry.node = node;
        place(entry.el, node);
        if (!sameContent(old, node)) this.refill(entry);
      }
      entry.el.style.zIndex = String(zIndex++);
      const selected = selection.nodes.has(id);
      entry.el.toggleClass("is-selected", selected);
      // Only a lone card scrolls: hundreds of scroll areas would halve the frame rate.
      entry.el.toggleClass("is-only-selected", selected && selection.nodes.size === 1);
    }
    this.renderEdges(board.edges, nodes, selection.edge);
  }

  /** Redraws the cards that show a file whose content changed. */
  refreshFile(path: string): void {
    for (const entry of this.nodes.values()) if (entry.node.file === path) this.refill(entry);
  }

  /** The line shown while a new edge is being dragged out. */
  showDraft(path: string | null): void {
    this.draft.setAttribute("d", path ?? "");
  }

  edgeMiddle(id: string): Point | null {
    const entry = this.edges.get(id);
    return entry ? edgeCurve(entry.from, entry.edge.fromSide, entry.to, entry.edge.toSide).middle : null;
  }

  private createNode(node: CanvasNode): NodeEntry {
    const layer = node.type === "group" ? this.groupLayer : this.nodeLayer;
    const el = layer.createDiv({ cls: "vb-node", attr: { "data-id": node.id, "data-type": node.type } });
    place(el, node);
    const entry = { node, el, content: this.content.fill(el, node) };
    this.nodes.set(node.id, entry);
    return entry;
  }

  private refill(entry: NodeEntry): void {
    this.content.removeChild(entry.content);
    entry.content = this.content.fill(entry.el, entry.node);
  }

  private renderEdges(edges: JsonObject[], nodes: ReadonlyMap<unknown, CanvasNode>, selected: string | null): void {
    const seen = new Set<string>();
    for (const edge of edges) {
      const { id } = edge;
      const from = nodes.get(edge.fromNode);
      const to = nodes.get(edge.toNode);
      if (typeof id !== "string" || !from || !to) continue;
      seen.add(id);
      let entry = this.edges.get(id);
      if (entry?.edge !== edge || entry.from !== from || entry.to !== to) {
        const attr = { "data-edge-id": id };
        entry = {
          edge, from, to,
          hit: entry?.hit ?? this.edgeLayer.createSvg("path", { cls: "vb-edge-hit", attr }),
          path: entry?.path ?? this.edgeLayer.createSvg("path", "vb-edge"),
          label: entry?.label ?? this.labelLayer.createDiv({ cls: "vb-edge-label", attr }),
        };
        this.edges.set(id, entry);
        this.drawEdge(entry);
      }
      entry.path.toggleClass("is-selected", id === selected);
    }
    for (const [id, { hit, path, label }] of this.edges) {
      if (seen.has(id)) continue;
      hit.remove();
      path.remove();
      label.remove();
      this.edges.delete(id);
    }
  }

  private drawEdge({ edge, from, to, hit, path, label }: EdgeEntry): void {
    const curve = edgeCurve(from, edge.fromSide, to, edge.toSide);
    const marker = `url(#${this.marker})`;
    hit.setAttribute("d", curve.path);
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
