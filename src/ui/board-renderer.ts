import type { Component } from "obsidian";
import { isCanvasNode, type Board, type CanvasNode, type JsonObject } from "../core/canvas";
import { edgeCurve, type Point, type Rect } from "../core/geometry";
import { createId } from "../core/model";
import { sameContent, setColor, type CardContent } from "./card-content";

interface NodeEntry {
  node: CanvasNode;
  el: HTMLElement;
  /** Null until the card comes near the screen for the first time, or while its content is outdated. */
  content: Component | null;
  visible: boolean;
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

/** Time to spend per frame on filling cards, which leaves room to respond to input. */
const FILL_BUDGET = 8;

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
  /** Visible cards waiting for their content. */
  private readonly unfilled = new Set<NodeEntry>();
  private readonly observer: IntersectionObserver;

  constructor(viewport: HTMLElement, private readonly world: HTMLElement, private readonly content: CardContent) {
    // Card content outside the view would still slow down every frame. The margin loads it ahead of a pan.
    this.observer = new IntersectionObserver((changes) => { this.showNearby(changes); }, { root: viewport, rootMargin: "50%" });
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
      this.clear(entry);
      this.observer.unobserve(entry.el);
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

  /** Redraws the cards that show a file whose content changed, or only those that show a section of it. */
  refreshFile(path: string, sectionsOnly: boolean): void {
    for (const entry of this.nodes.values()) {
      if (entry.node.file === path && (!sectionsOnly || entry.node.subpath)) this.refill(entry);
    }
  }

  destroy(): void {
    this.observer.disconnect();
    this.unfilled.clear();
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
    const el = layer.createDiv({ cls: "vb-node is-offscreen", attr: { "data-id": node.id, "data-type": node.type } });
    place(el, node);
    const entry: NodeEntry = { node, el, content: null, visible: false };
    this.nodes.set(node.id, entry);
    this.observer.observe(el);
    return entry;
  }

  private showNearby(changes: IntersectionObserverEntry[]): void {
    for (const { target, isIntersecting } of changes) {
      const entry = this.nodes.get((target as HTMLElement).dataset.id ?? "");
      if (entry?.el !== target) continue;
      entry.visible = isIntersecting;
      entry.el.toggleClass("is-offscreen", !isIntersecting);
      if (!isIntersecting) this.unfilled.delete(entry);
      else if (!entry.content) this.unfilled.add(entry);
    }
    this.fillSome();
  }

  private fillSome(): void {
    const end = performance.now() + FILL_BUDGET;
    for (const entry of this.unfilled) {
      if (performance.now() > end) {
        this.world.win.requestAnimationFrame(() => { this.fillSome(); });
        return;
      }
      this.unfilled.delete(entry);
      entry.content = this.content.fill(entry.el, entry.node);
    }
  }

  private clear(entry: NodeEntry): void {
    this.unfilled.delete(entry);
    if (entry.content) this.content.removeChild(entry.content);
    entry.content = null;
  }

  private refill(entry: NodeEntry): void {
    this.clear(entry);
    if (entry.visible) entry.content = this.content.fill(entry.el, entry.node);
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
