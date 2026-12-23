import { Component, setIcon } from "obsidian";
import { isCanvasNode, type Board, type CanvasNode } from "../core/canvas";
import {
  boundsOf, contains, fitCamera, HANDLES, intersects, rectBetween, resizeRect, toWorld, zoomAt,
  type Camera, type Handle, type Point,
} from "../core/geometry";
import { duplicateNodes, removeNodes, updateNodes, withGroupMembers } from "../core/model";
import { BoardRenderer, place } from "./board-renderer";

export interface BoardHost {
  edit(board: Board): void;
  undo(): void;
  redo(): void;
}

/** One pointer gesture, from press to release. */
interface Gesture {
  move(event: PointerEvent): void;
  /** Not called when the gesture is cancelled. */
  end?(): void;
}

const DRAG_THRESHOLD = 3;
const DUPLICATE_OFFSET = 20;
const ZOOM_STEP = 1.25;

/** The interactive surface: camera, selection, and pointer gestures. */
export class BoardCanvas extends Component {
  readonly el: HTMLElement;
  private readonly world: HTMLElement;
  private readonly renderer: BoardRenderer;
  private readonly frame: HTMLElement;
  private readonly marquee: HTMLElement;
  private readonly undoButton: HTMLElement;
  private readonly redoButton: HTMLElement;
  private board: Board = { nodes: [], edges: [] };
  /** Shown instead of the board while a gesture is in progress. */
  private preview: Board | null = null;
  private selection: ReadonlySet<string> = new Set();
  private gesture: Gesture | null = null;
  private spaceHeld = false;
  private view: Camera = { x: 0, y: 0, zoom: 1 };

  constructor(parent: HTMLElement, private readonly host: BoardHost) {
    super();
    this.el = parent.createDiv({ cls: "vb-canvas", attr: { tabindex: 0, "aria-label": "Visual Board canvas", "data-tooltip-delay": 100000 } });
    this.world = this.el.createDiv("vb-world");
    this.renderer = new BoardRenderer(this.world);
    this.frame = this.world.createDiv("vb-frame");
    for (const handle of HANDLES) this.frame.createDiv({ cls: "vb-handle", attr: { "data-handle": handle } });
    this.marquee = this.world.createDiv("vb-marquee");
    this.marquee.hide();

    const controls = parent.createDiv("vb-controls");
    const button = (icon: string, label: string, action: () => void) => {
      const el = controls.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
      setIcon(el, icon);
      this.registerDomEvent(el, "click", action);
      return el;
    };
    button("zoom-in", "Zoom in", () => { this.zoomBy(ZOOM_STEP); });
    button("zoom-out", "Zoom out", () => { this.zoomBy(1 / ZOOM_STEP); });
    button("maximize", "Zoom to fit", () => { this.fit(); });
    this.undoButton = button("undo-2", "Undo", () => { this.host.undo(); });
    this.redoButton = button("redo-2", "Redo", () => { this.host.redo(); });
  }

  override onload(): void {
    this.registerDomEvent(this.el, "wheel", (event) => { this.onWheel(event); }, { passive: false });
    this.registerDomEvent(this.el, "pointerdown", (event) => { this.onPointerDown(event); });
    this.registerDomEvent(this.el, "pointermove", (event) => { this.gesture?.move(event); });
    this.registerDomEvent(this.el, "pointerup", () => { this.finishGesture(); });
    this.registerDomEvent(this.el, "pointercancel", () => { this.cancelGesture(); });
    this.registerDomEvent(this.el, "keydown", (event) => {
      if (event.key !== " ") return;
      event.preventDefault();
      this.holdSpace(true);
    });
    this.registerDomEvent(this.el, "keyup", (event) => { if (event.key === " ") this.holdSpace(false); });
    this.registerDomEvent(this.el, "blur", () => { this.holdSpace(false); });
  }

  /** Shows a committed board. A gesture in progress was based on the old one, so it is dropped. */
  show(board: Board, history: { canUndo: boolean; canRedo: boolean }): void {
    this.board = board;
    this.gesture = null;
    this.preview = null;
    this.marquee.hide();
    this.undoButton.toggleAttribute("disabled", !history.canUndo);
    this.redoButton.toggleAttribute("disabled", !history.canRedo);
    this.select(this.nodes().filter((node) => this.selection.has(node.id)).map((node) => node.id));
  }

  get camera(): Camera {
    return this.view;
  }

  set camera(camera: Camera) {
    this.view = camera;
    this.world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`;
    this.frame.style.setProperty("--vb-zoom", String(camera.zoom));
    this.el.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
    // Keeps the dots readable: the spacing doubles each time zooming out halves it.
    const spacing = 20 * camera.zoom * 2 ** Math.max(0, Math.ceil(-Math.log2(camera.zoom)));
    this.el.style.backgroundSize = `${spacing}px ${spacing}px`;
  }

  fit(): void {
    const bounds = boundsOf(this.nodes());
    this.camera = bounds ? fitCamera(bounds, this.viewport()) : { x: 0, y: 0, zoom: 1 };
  }

  selectAll(): void {
    this.select(this.nodes().map((node) => node.id));
  }

  /** Returns false when there was nothing to cancel. */
  cancel(): boolean {
    if (this.gesture) {
      this.cancelGesture();
      return true;
    }
    if (this.selection.size === 0) return false;
    this.select([]);
    return true;
  }

  deleteSelection(): void {
    if (this.selection.size > 0) this.host.edit(removeNodes(this.board, this.selection));
  }

  duplicateSelection(): void {
    if (this.selection.size === 0) return;
    const ids = withGroupMembers(this.board, this.selection);
    const copy = duplicateNodes(this.board, ids, DUPLICATE_OFFSET, DUPLICATE_OFFSET);
    this.host.edit(copy.board);
    this.select(copy.ids);
  }

  private nodes(): CanvasNode[] {
    return this.board.nodes.filter(isCanvasNode);
  }

  private viewport() {
    return { width: this.el.clientWidth, height: this.el.clientHeight };
  }

  private select(ids: Iterable<string>): void {
    this.selection = new Set(ids);
    this.render();
  }

  private render(): void {
    const board = this.preview ?? this.board;
    this.renderer.render(board, this.selection);
    const [only] = this.selection;
    const node = this.selection.size === 1 && board.nodes.filter(isCanvasNode).find(({ id }) => id === only);
    this.frame.toggle(Boolean(node));
    if (node) place(this.frame, node);
  }

  private zoomBy(factor: number): void {
    const { width, height } = this.viewport();
    this.camera = zoomAt(this.view, { x: width / 2, y: height / 2 }, factor);
  }

  private holdSpace(held: boolean): void {
    this.spaceHeld = held;
    this.el.toggleClass("is-pannable", held);
  }

  private screenPoint(event: MouseEvent): Point {
    const box = this.el.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      // Pinch gestures arrive as ctrl+wheel with small deltas; mouse wheels send large ones.
      const delta = Math.max(-30, Math.min(30, event.deltaY));
      this.camera = zoomAt(this.view, this.screenPoint(event), Math.exp(-delta / 100));
    } else {
      this.camera = { ...this.view, x: this.view.x - event.deltaX, y: this.view.y - event.deltaY };
    }
  }

  private onPointerDown(event: PointerEvent): void {
    if (this.gesture) return;
    const target = event.target as Element;
    const handle = target.closest<HTMLElement>(".vb-handle")?.dataset.handle as Handle | undefined;
    const nodeId = target.closest<HTMLElement>(".vb-node")?.dataset.id;
    if (event.button === 1 || (event.button === 0 && this.spaceHeld)) this.gesture = this.pan(event);
    else if (event.button !== 0) return;
    else if (handle) this.gesture = this.resize(event, handle);
    else if (nodeId === undefined) this.gesture = this.selectArea(event);
    else if (event.shiftKey) this.toggle(nodeId);
    else this.gesture = this.drag(event, nodeId);
    event.preventDefault();
    this.el.focus({ preventScroll: true });
    if (this.gesture) this.el.setPointerCapture(event.pointerId);
  }

  private finishGesture(): void {
    const gesture = this.gesture;
    const preview = this.preview;
    this.cancelGesture();
    gesture?.end?.();
    if (preview) this.host.edit(preview);
  }

  private cancelGesture(): void {
    this.gesture = null;
    this.preview = null;
    this.marquee.hide();
    this.render();
  }

  private toggle(id: string): void {
    const next = new Set(this.selection);
    if (!next.delete(id)) next.add(id);
    this.select(next);
  }

  private pan(start: PointerEvent): Gesture {
    const from = this.view;
    return {
      move: (event) => {
        this.camera = {
          ...from,
          x: from.x + event.clientX - start.clientX,
          y: from.y + event.clientY - start.clientY,
        };
      },
    };
  }

  /** Reports the distance dragged in board units, once the pointer has clearly moved. */
  private dragBy(start: PointerEvent, update: (dx: number, dy: number) => Board): Gesture["move"] {
    let moved = false;
    return (event) => {
      const dx = event.clientX - start.clientX;
      const dy = event.clientY - start.clientY;
      moved ||= Math.hypot(dx, dy) >= DRAG_THRESHOLD;
      if (!moved) return;
      this.preview = update(Math.round(dx / this.view.zoom), Math.round(dy / this.view.zoom));
      this.render();
    };
  }

  private drag(start: PointerEvent, id: string): Gesture {
    if (!this.selection.has(id)) this.select([id]);
    const ids = withGroupMembers(this.board, this.selection);
    let moved = false;
    const move = this.dragBy(start, (dx, dy) => {
      moved = true;
      return updateNodes(this.board, ids, (node) => ({ x: node.x + dx, y: node.y + dy }));
    });
    return { move, end: () => { if (!moved) this.select([id]); } };
  }

  private resize(start: PointerEvent, handle: Handle): Gesture {
    return {
      move: this.dragBy(start, (dx, dy) =>
        updateNodes(this.board, this.selection, (node) => ({ ...resizeRect(node, handle, dx, dy) })),
      ),
    };
  }

  private selectArea(start: PointerEvent): Gesture {
    const from = toWorld(this.view, this.screenPoint(start));
    const kept = start.shiftKey ? [...this.selection] : [];
    this.select(kept);
    return {
      move: (event) => {
        const area = rectBetween(from, toWorld(this.view, this.screenPoint(event)));
        place(this.marquee, area);
        this.marquee.show();
        const hits = this.nodes().filter((node) =>
          node.type === "group" ? contains(area, node) : intersects(area, node),
        );
        this.select([...kept, ...hits.map((node) => node.id)]);
      },
    };
  }
}
