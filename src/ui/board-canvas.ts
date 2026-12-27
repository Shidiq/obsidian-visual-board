import { Component, setIcon } from "obsidian";
import { isCanvasNode, type Board, type CanvasNode } from "../core/canvas";
import { COLUMN, isColumn, layoutColumns } from "../core/columns";
import { parseLink, toggleTask } from "../core/content";
import {
  boundsOf, contains, dragCamera, edgeCurve, fitCamera, HANDLES, intersects, nearestSide, rectBetween,
  scrollIntoView, toWorld, zoomAt,
  type Camera, type Handle, type Point, type Rect, type Side, type Size,
} from "../core/geometry";
import { describeNode, nearestCard, nextCard, nudge } from "../core/keyboard";
import {
  addEdge, addNodes, createId, duplicateNodes, newNode, removeEdges, removeNodes, resizeNode, updateEdges,
  updateNodes, withGroupMembers,
} from "../core/model";
import type { FileMove } from "../core/session";
import { BoardRenderer, place } from "./board-renderer";
import type { CardContent } from "./card-content";
import { InlineEditor, type EditorOptions } from "./inline-editor";

export interface BoardHost {
  /** The board can be explored but not changed. */
  readonly readOnly: boolean;
  /** Moves are the file moves that undoing this edit must reverse. */
  edit(board: Board, undoMoves?: FileMove[]): void;
  undo(): void;
  redo(): void;
  openFile(path: string): void;
  openLink(link: string, sourcePath: string): void;
  createNote(): void;
  createBoard(): void;
  search(): void;
  editInCanvas(): void;
  /** Returns false when the dragged data holds nothing for this board. */
  drop(data: DataTransfer, at: Point): boolean;
}

/** One pointer gesture, from press to release. */
interface Gesture {
  start: PointerEvent;
  moved: boolean;
  /** Only called once the pointer has clearly moved. */
  move(event: PointerEvent): void;
  /** Not called when the gesture is cancelled. */
  end?(moved: boolean): void;
}

const DRAG_THRESHOLD = 3;
/** Fingers wobble more than a mouse does. */
const TAP_THRESHOLD = 10;
const OFFSET = 20;
const ZOOM_STEP = 1.25;
/** Below this, body text is under 2 pixels tall, and drawing it only costs time. */
const READABLE_ZOOM = 0.1;
const NUDGE = 10;
const BIG_NUDGE = 50;
const ARROWS: Record<string, Point | undefined> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowRight: { x: 1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
};
const SIDES: Side[] = ["top", "right", "bottom", "left"];
const LABEL_HEIGHT = 32;
const TEXT_SIZE: Size = { width: 260, height: 120 };
const CHECKLIST_SIZE: Size = { width: 260, height: 160 };
const LINK_SIZE: Size = { width: 260, height: 90 };

/** The interactive surface: camera, selection, editing, and pointer gestures. */
export class BoardCanvas extends Component {
  readonly el: HTMLElement;
  private readonly world: HTMLElement;
  private readonly renderer: BoardRenderer;
  private readonly frame: HTMLElement;
  private readonly marquee: HTMLElement;
  private readonly status: HTMLElement;
  private readonly undoButton?: HTMLElement;
  private readonly redoButton?: HTMLElement;
  private board: Board = { nodes: [], edges: [] };
  /** Shown instead of the board while a gesture is in progress. */
  private preview: Board | null = null;
  private selection: ReadonlySet<string> = new Set();
  private selectedEdge: string | null = null;
  private gesture: Gesture | null = null;
  private editor: InlineEditor | null = null;
  private spaceHeld = false;
  private view: Camera = { x: 0, y: 0, zoom: 1 };
  /** Last pointer position on screen over the canvas, where pasted cards go. */
  private pointer: Point | null = null;
  /** Read-only boards: where each finger on the board was last seen. */
  private readonly fingers = new Map<number, Point>();
  /** Read-only boards: the fingers moved the board, so lifting them is not a tap. */
  private panned = false;

  constructor(parent: HTMLElement, private readonly host: BoardHost, private readonly content: CardContent) {
    super();
    this.addChild(content);
    // Obsidian turns every aria-label into a hover tooltip, so the name comes from hidden text.
    const helpId = `vb-help-${createId()}`;
    parent.createDiv({
      cls: "vb-visually-hidden",
      text: host.readOnly
        ? "Read-only board. Press Enter to select a card, Tab to go to the next one, Enter to open it, "
          + "arrow keys to move the view, and Escape to clear the selection."
        : "Board. Press Enter to select a card, Tab to go to the next one, arrow keys to move it, "
          + "Enter to open or edit it, and Escape to clear the selection.",
      attr: { id: helpId },
    });
    this.status = parent.createDiv({ cls: "vb-visually-hidden", attr: { role: "status" } });
    this.el = parent.createDiv({ cls: "vb-canvas", attr: { tabindex: 0, role: "application", "aria-labelledby": helpId } });
    // Native Canvas uses the same attribute to keep pans from opening the mobile sidebars.
    if (host.readOnly) this.el.dataset.ignoreSwipe = "true";
    this.world = this.el.createDiv("vb-world");
    this.renderer = new BoardRenderer(this.el, this.world, content);
    this.frame = this.world.createDiv("vb-frame");
    for (const handle of HANDLES) this.frame.createDiv({ cls: "vb-handle", attr: { "data-handle": handle } });
    for (const side of SIDES) this.frame.createDiv({ cls: "vb-connector", attr: { "data-side": side } });
    this.marquee = this.world.createDiv("vb-marquee");
    this.marquee.hide();

    const view = this.toolbar(parent, "vb-controls");
    view("zoom-in", "Zoom in", () => { this.zoomBy(ZOOM_STEP); });
    view("zoom-out", "Zoom out", () => { this.zoomBy(1 / ZOOM_STEP); });
    view("maximize", "Zoom to fit", () => { this.fit(); });
    view("search", "Search", () => { this.host.search(); });
    if (host.readOnly) {
      view("pencil", "Edit in Canvas", () => { this.host.editInCanvas(); });
      return;
    }
    this.undoButton = view("undo-2", "Undo", () => { this.host.undo(); });
    this.redoButton = view("redo-2", "Redo", () => { this.host.redo(); });

    const create = this.toolbar(parent, "vb-create");
    create("sticky-note", "Add text card", () => { this.addText("", TEXT_SIZE); });
    create("list-checks", "Add checklist", () => { this.addText("- [ ] ", CHECKLIST_SIZE); });
    create("file-plus", "Add note", () => { this.host.createNote(); });
    create("layout-template", "Add board", () => { this.host.createBoard(); });
    create("rows-3", "Add column", () => { this.addColumn(); });
  }

  override onload(): void {
    const { el } = this;
    this.register(() => { this.renderer.destroy(); });
    this.registerDomEvent(el, "wheel", (event) => { this.onWheel(event); }, { passive: false });
    this.registerDomEvent(el, "click", (event) => { this.onClick(event); });
    // Links and images would otherwise start a browser drag and cancel ours.
    this.registerDomEvent(el, "dragstart", (event) => { event.preventDefault(); });
    this.registerDomEvent(el, "keydown", (event) => {
      // Text fields and card content handle their own keys.
      if (event.target === el && this.onKeydown(event)) event.preventDefault();
    });
    if (this.host.readOnly) {
      this.registerDomEvent(el, "pointerdown", (event) => { this.onFingerDown(event); });
      this.registerDomEvent(el, "pointermove", (event) => { this.onFingerMove(event); });
      this.registerDomEvent(el, "pointerup", (event) => { this.fingers.delete(event.pointerId); });
      this.registerDomEvent(el, "pointercancel", (event) => { this.fingers.delete(event.pointerId); });
      return;
    }
    this.registerDomEvent(el, "pointerdown", (event) => { this.onPointerDown(event); });
    this.registerDomEvent(el, "pointermove", (event) => { this.onPointerMove(event); });
    this.registerDomEvent(el, "pointerup", () => { this.finishGesture(); });
    this.registerDomEvent(el, "pointercancel", () => { this.cancelGesture(); });
    this.registerDomEvent(el, "pointerleave", () => { this.pointer = null; });
    this.registerDomEvent(el, "dblclick", (event) => { this.onDoubleClick(event); });
    this.registerDomEvent(el, "paste", (event) => { this.onPaste(event); });
    this.registerDomEvent(el, "dragover", (event) => {
      if (!event.dataTransfer?.types.includes("text/uri-list")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    });
    this.registerDomEvent(el, "drop", (event) => {
      if (event.dataTransfer && this.host.drop(event.dataTransfer, this.worldPoint(event))) event.preventDefault();
    });
    this.registerDomEvent(el, "keyup", (event) => { if (event.key === " ") this.holdSpace(false); });
    this.registerDomEvent(el, "blur", () => { this.holdSpace(false); });
  }

  /** Shows a committed board. A gesture in progress was based on the old one, so it is dropped. */
  show(board: Board, history: { canUndo: boolean; canRedo: boolean }): void {
    this.board = board;
    this.dropGesture();
    this.undoButton?.toggleAttribute("disabled", !history.canUndo);
    this.redoButton?.toggleAttribute("disabled", !history.canRedo);
    const ids = new Set(this.nodes().map((node) => node.id));
    this.selection = new Set([...this.selection].filter((id) => ids.has(id)));
    if (!board.edges.some((edge) => edge.id === this.selectedEdge)) this.selectedEdge = null;
    this.render();
  }

  refreshFile(path: string, sectionsOnly = false): void {
    this.renderer.refreshFile(path, sectionsOnly);
  }

  get camera(): Camera {
    return this.view;
  }

  set camera(camera: Camera) {
    this.view = camera;
    this.world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`;
    this.frame.style.setProperty("--vb-zoom", String(camera.zoom));
    this.world.toggleClass("is-far", camera.zoom < READABLE_ZOOM);
    this.el.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
    // Keeps the dots readable: the spacing doubles each time zooming out halves it.
    const spacing = 20 * camera.zoom * 2 ** Math.max(0, Math.ceil(-Math.log2(camera.zoom)));
    this.el.style.backgroundSize = `${spacing}px ${spacing}px`;
  }

  focus(): void {
    this.el.focus({ preventScroll: true });
  }

  get editing(): boolean {
    return this.editor !== null;
  }

  fit(): void {
    const bounds = boundsOf(this.nodes());
    this.camera = bounds ? fitCamera(bounds, this.viewport()) : { x: 0, y: 0, zoom: 1 };
  }

  /** Brings cards into view and selects them. */
  reveal(ids: string[]): void {
    const targets = this.nodes().filter((node) => ids.includes(node.id));
    const bounds = boundsOf(targets);
    if (!bounds) return;
    this.camera = fitCamera(bounds, this.viewport());
    this.select(targets.map((node) => node.id));
  }

  selectAll(): void {
    this.select(this.nodes().map((node) => node.id));
  }

  /** Returns false when there was nothing to cancel. */
  cancel(): boolean {
    if (this.editor) this.finishEditing();
    else if (this.gesture) this.cancelGesture();
    else if (this.selection.size > 0 || this.selectedEdge !== null) this.select([]);
    else return false;
    return true;
  }

  deleteSelection(): void {
    if (this.selectedEdge !== null) this.commit(removeEdges(this.board, [this.selectedEdge]));
    else if (this.selection.size > 0) this.commit(removeNodes(this.board, this.selection));
  }

  duplicateSelection(): void {
    if (this.selection.size === 0) return;
    const ids = withGroupMembers(this.board, this.selection);
    const originals = this.nodes().filter((node) => ids.has(node.id));
    // A copy on top of a column would take the original's cards, so it goes beside it.
    const beside = originals.some(isColumn);
    const dx = beside ? (boundsOf(originals)?.width ?? 0) + OFFSET : OFFSET;
    const copy = duplicateNodes(this.board, ids, dx, beside ? 0 : OFFSET);
    this.commit(copy.board);
    this.select(copy.ids);
  }

  /** Adds cards centred on a point, or in the middle of the view. */
  add(cards: { type: string; size: Size; fields: Record<string, unknown> }[], at?: Point, undoMoves?: FileMove[]): CanvasNode[] {
    const { width, height } = this.viewport();
    let { x, y } = at ?? toWorld(this.view, { x: width / 2, y: height / 2 });
    const added: CanvasNode[] = [];
    for (const { type, size, fields } of cards) {
      let node = newNode(type, { x: x - size.width / 2, y: y - size.height / 2 }, size, fields);
      while ([...this.nodes(), ...added].some((other) => other.x === node.x && other.y === node.y)) {
        node = { ...node, x: node.x + OFFSET, y: node.y + OFFSET };
      }
      added.push(node);
      x += OFFSET;
      y += OFFSET;
    }
    this.commit(addNodes(this.board, added), undoMoves);
    this.select(added.map((node) => node.id));
    return added;
  }

  /** Commits the open text field, if any. */
  finishEditing(): void {
    const { editor } = this;
    if (!editor) return;
    this.editor = null;
    const hadFocus = editor.el === editor.el.ownerDocument.activeElement;
    editor.commit();
    this.removeChild(editor);
    if (hadFocus) this.el.focus({ preventScroll: true });
  }

  private toolbar(parent: HTMLElement, cls: string) {
    const bar = parent.createDiv({ cls: `vb-toolbar ${cls}`, attr: { role: "toolbar" } });
    return (icon: string, label: string, action: () => void): HTMLElement => {
      const button = bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
      setIcon(button, icon);
      this.registerDomEvent(button, "click", action);
      return button;
    };
  }

  private commit(board: Board, undoMoves?: FileMove[]): void {
    this.host.edit(layoutColumns(board), undoMoves);
  }

  private nodes(): CanvasNode[] {
    return this.board.nodes.filter(isCanvasNode);
  }

  private node(id: string | undefined): CanvasNode | undefined {
    return this.nodes().find((node) => node.id === id);
  }

  private viewport(): Size {
    return { width: this.el.clientWidth, height: this.el.clientHeight };
  }

  private select(ids: Iterable<string>, edge: string | null = null): void {
    this.selection = new Set(ids);
    this.selectedEdge = edge;
    this.render();
  }

  private render(): void {
    const board = this.preview ?? this.board;
    this.renderer.render(board, { nodes: this.selection, edge: this.selectedEdge });
    const [only] = this.selection;
    const node = !this.host.readOnly && this.selection.size === 1 && board.nodes.filter(isCanvasNode).find(({ id }) => id === only);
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

  /** Returns false for keys the canvas does not use, so that Tab can leave it. */
  private onKeydown(event: KeyboardEvent): boolean {
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    const [current] = this.selection;
    const arrow = ARROWS[event.key];
    if (event.key === " " && !this.host.readOnly) this.holdSpace(true);
    else if (arrow) {
      const distance = event.shiftKey ? BIG_NUDGE : NUDGE;
      if (this.selection.size > 0 && !this.host.readOnly) {
        this.commit(nudge(this.board, this.selection, arrow.x * distance, arrow.y * distance));
        const node = this.node(current);
        if (node && this.selection.size === 1) this.camera = scrollIntoView(this.view, node, this.viewport());
      } else {
        this.camera = { ...this.view, x: this.view.x - arrow.x * BIG_NUDGE, y: this.view.y - arrow.y * BIG_NUDGE };
      }
    } else if (event.key === "Tab" && current !== undefined) {
      const next = nextCard(this.board, current, event.shiftKey);
      if (next === null) {
        this.select([]);
        return false;
      }
      this.goToCard(next);
    } else if (event.key === "Enter") {
      const { width, height } = this.viewport();
      if (current === undefined) {
        const nearest = nearestCard(this.board, toWorld(this.view, { x: width / 2, y: height / 2 }));
        if (nearest !== null) this.goToCard(nearest);
      } else if (this.selection.size === 1) this.openNode(current);
    } else return false;
    return true;
  }

  private goToCard(id: string): void {
    const node = this.node(id);
    if (!node) return;
    this.select([id]);
    this.camera = scrollIntoView(this.view, node, this.viewport());
    this.status.setText(describeNode(node));
  }

  private screenPoint(event: MouseEvent): Point {
    const box = this.el.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private worldPoint(event: MouseEvent): Point {
    return toWorld(this.view, this.screenPoint(event));
  }

  private onWheel(event: WheelEvent): void {
    const zooming = event.ctrlKey || event.metaKey;
    if (!zooming && scrollsItself(event.target as Element)) return;
    event.preventDefault();
    if (zooming) {
      // Pinch gestures arrive as ctrl+wheel with small deltas; mouse wheels send large ones.
      const delta = Math.max(-30, Math.min(30, event.deltaY));
      this.camera = zoomAt(this.view, this.screenPoint(event), Math.exp(-delta / 100));
    } else {
      this.camera = { ...this.view, x: this.view.x - event.deltaX, y: this.view.y - event.deltaY };
    }
  }

  // Creating and editing

  private addText(text: string, size: Size, at?: Point): void {
    const [node] = this.add([{ type: "text", size, fields: { text } }], at);
    if (node) this.editNode(node.id);
  }

  private addColumn(): void {
    const size = { width: COLUMN.width, height: COLUMN.minHeight };
    const [node] = this.add([{ type: "group", size, fields: { label: "Column", visualBoardColumn: true } }]);
    if (node) this.editNode(node.id);
  }

  private onPaste(event: ClipboardEvent): void {
    if (event.target instanceof HTMLTextAreaElement) return;
    const link = parseLink(event.clipboardData?.getData("text/plain") ?? "");
    if (!link) return;
    event.preventDefault();
    const fields = { url: link.url, ...(link.title && { visualBoardTitle: link.title }) };
    this.add([{ type: "link", size: LINK_SIZE, fields }], this.pointer ? toWorld(this.view, this.pointer) : undefined);
  }

  private onClick(event: MouseEvent): void {
    if (this.panned) {
      event.preventDefault();
      return;
    }
    const target = event.target as Element;
    const node = this.node(nodeIdAt(target));
    const link = target.closest<HTMLElement>("a.internal-link");
    if (link) {
      event.preventDefault();
      const source = node?.type === "file" && typeof node.file === "string" ? node.file : this.content.boardPath();
      this.host.openLink(link.dataset.href ?? link.getAttribute("href") ?? "", source);
      return;
    }
    if (!target.matches("input.task-list-item-checkbox")) {
      if (this.host.readOnly && !target.closest("a")) this.onTap(node);
      return;
    }
    // The board is redrawn from the new text. Checkboxes inside notes and embeds are read-only.
    event.preventDefault();
    if (this.host.readOnly) return;
    if (node?.type !== "text" || typeof node.text !== "string" || target.closest(".internal-embed")) return;
    const boxes = [...(target.closest(".vb-content")?.querySelectorAll("input.task-list-item-checkbox") ?? [])];
    const index = boxes.filter((box) => !box.closest(".internal-embed")).indexOf(target);
    const text = toggleTask(node.text, index);
    this.commit(updateNodes(this.board, [node.id], () => ({ text })));
  }

  /** Opens files. Text cards are selected instead, which lets long ones scroll. */
  private onTap(node: CanvasNode | undefined): void {
    if (node?.type === "file") this.openNode(node.id);
    else this.select(node && node.type !== "group" ? [node.id] : []);
  }

  private onDoubleClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (target.closest("a, input, textarea, .vb-handle, .vb-connector")) return;
    const edgeId = target.closest<HTMLElement>("[data-edge-id]")?.getAttribute("data-edge-id");
    const node = this.node(nodeIdAt(target));
    if (edgeId) this.editEdge(edgeId);
    else if (!node) this.addText("", TEXT_SIZE, this.worldPoint(event));
    else if (node.type === "group" && !target.closest(".vb-group-label")) this.addText("", TEXT_SIZE, this.worldPoint(event));
    else this.openNode(node.id);
  }

  private openNode(id: string): void {
    const node = this.node(id);
    if (node?.type === "file" && typeof node.file === "string") this.host.openFile(node.file);
    else this.editNode(id);
  }

  private editNode(id: string): void {
    const node = this.node(id);
    if (!node || this.host.readOnly) return;
    if (node.type === "text") this.editText(node);
    else if (node.type === "group") {
      const rect = { x: node.x, y: node.y - LABEL_HEIGHT, width: node.width, height: LABEL_HEIGHT };
      this.editField(node, "label", "Title", rect);
    } else if (node.type === "link") {
      this.editField(node, "visualBoardTitle", "Link title", { ...node, height: LABEL_HEIGHT + 8 });
    }
  }

  private editField(node: CanvasNode, field: string, label: string, rect: Rect): void {
    this.openEditor({
      rect, label, multiline: false,
      value: typeof node[field] === "string" ? node[field] : "",
      commit: (value) => {
        this.commit(updateNodes(this.board, [node.id], () => ({ [field]: value.trim() || undefined })));
      },
    });
  }

  private editEdge(id: string): void {
    const edge = this.board.edges.find((candidate) => candidate.id === id);
    const middle = this.renderer.edgeMiddle(id);
    if (!edge || !middle) return;
    this.openEditor({
      rect: { x: middle.x - 80, y: middle.y - LABEL_HEIGHT / 2, width: 160, height: LABEL_HEIGHT },
      label: "Edge label", multiline: false,
      value: typeof edge.label === "string" ? edge.label : "",
      commit: (value) => { this.commit(updateEdges(this.board, [id], { label: value.trim() || undefined })); },
    });
    this.select([], id);
  }

  private editText(node: CanvasNode): void {
    let { id } = node;
    let known = typeof node.text === "string" ? node.text : "";
    this.openEditor({
      rect: node, label: "Card text", multiline: true, value: known,
      commit: (text) => {
        if (text === known) return;
        const current = this.node(id);
        if (current?.text === known) this.commit(updateNodes(this.board, [id], () => ({ text })));
        else {
          // The card was changed or deleted from outside while typing: keep both versions.
          const at = { x: node.x + OFFSET, y: node.y + OFFSET };
          const copy = newNode("text", at, node, { text });
          ({ id } = copy);
          this.commit(addNodes(this.board, [copy]));
        }
        known = text;
      },
    });
  }

  private openEditor(options: Omit<EditorOptions, "done">): void {
    this.finishEditing();
    this.editor = this.addChild(new InlineEditor(this.world, {
      ...options,
      // Leaving a title untouched must not write, nor undo a change made elsewhere in the meantime.
      commit: (value) => { if (options.multiline || value !== options.value) options.commit(value); },
      done: () => { this.finishEditing(); },
    }));
  }

  // Read-only navigation: one finger pans, two also zoom

  private onFingerDown(event: PointerEvent): void {
    // A primary pointer is the first one down, so any finger still listed was never seen lifting.
    if (event.isPrimary) {
      this.fingers.clear();
      this.panned = false;
    }
    if (this.fingers.size === 2 || scrollsItself(event.target as Element)) return;
    this.fingers.set(event.pointerId, this.screenPoint(event));
    if (this.fingers.size === 2) this.panned = true;
  }

  private onFingerMove(event: PointerEvent): void {
    const last = this.fingers.get(event.pointerId);
    if (!last) return;
    const point = this.screenPoint(event);
    if (!this.panned) {
      if (Math.hypot(point.x - last.x, point.y - last.y) < TAP_THRESHOLD) return;
      this.panned = true;
      this.el.setPointerCapture(event.pointerId);
    }
    const from = [...this.fingers.values()] as [Point, Point?];
    this.fingers.set(event.pointerId, point);
    this.camera = dragCamera(this.view, from, [...this.fingers.values()] as [Point, Point?]);
  }

  // Pointer gestures

  private onPointerDown(event: PointerEvent): void {
    const target = event.target as Element;
    if (this.gesture || target.closest(".vb-editor")) return;
    const handle = target.closest<HTMLElement>(".vb-handle")?.dataset.handle as Handle | undefined;
    const side = target.closest<HTMLElement>(".vb-connector")?.dataset.side as Side | undefined;
    const edgeId = target.closest("[data-edge-id]")?.getAttribute("data-edge-id");
    const nodeId = nodeIdAt(target);
    this.finishEditing();
    event.preventDefault();
    this.el.focus({ preventScroll: true });
    if (event.button === 1 || (event.button === 0 && this.spaceHeld)) this.gesture = this.pan(event);
    else if (event.button !== 0) return;
    else if (handle) this.gesture = this.resize(event, handle);
    else if (side) this.gesture = this.connect(event, side);
    else if (edgeId) this.select([], edgeId);
    else if (nodeId === undefined) this.gesture = this.selectArea(event);
    else if (event.shiftKey) this.toggle(nodeId);
    else this.gesture = this.drag(event, nodeId);
  }

  private onPointerMove(event: PointerEvent): void {
    this.pointer = this.screenPoint(event);
    const { gesture } = this;
    if (!gesture) return;
    if (event.buttons === 0) {
      // The button was released outside the canvas before the pointer was captured.
      this.cancelGesture();
      return;
    }
    if (!gesture.moved) {
      const { clientX, clientY } = gesture.start;
      if (Math.hypot(event.clientX - clientX, event.clientY - clientY) < DRAG_THRESHOLD) return;
      gesture.moved = true;
      // Capturing earlier would redirect plain clicks away from links and checkboxes.
      this.el.setPointerCapture(event.pointerId);
    }
    gesture.move(event);
  }

  private finishGesture(): void {
    const { gesture, preview } = this;
    if (!gesture) return;
    this.cancelGesture();
    gesture.end?.(gesture.moved);
    if (preview) this.commit(preview);
  }

  private cancelGesture(): void {
    this.dropGesture();
    this.render();
  }

  private dropGesture(): void {
    this.gesture = null;
    this.preview = null;
    this.marquee.hide();
    this.renderer.showDraft(null);
  }

  private toggle(id: string): void {
    const next = new Set(this.selection);
    if (!next.delete(id)) next.add(id);
    this.select(next);
  }

  private pan(start: PointerEvent): Gesture {
    const from = this.view;
    return {
      start,
      moved: false,
      move: (event) => {
        this.camera = {
          ...from,
          x: from.x + event.clientX - start.clientX,
          y: from.y + event.clientY - start.clientY,
        };
      },
    };
  }

  /** Shows the board that results from dragging a distance in board units; releasing commits it. */
  private change(start: PointerEvent, update: (dx: number, dy: number) => Board): Gesture {
    // In board units, so that scrolling or zooming halfway keeps the card under the pointer.
    const from = this.worldPoint(start);
    return {
      start,
      moved: false,
      move: (event) => {
        const to = this.worldPoint(event);
        this.preview = update(Math.round(to.x - from.x), Math.round(to.y - from.y));
        this.render();
      },
    };
  }

  private drag(start: PointerEvent, id: string): Gesture {
    if (!this.selection.has(id)) this.select([id]);
    const ids = withGroupMembers(this.board, this.selection);
    const columnMoves = this.nodes().some((node) => ids.has(node.id) && isColumn(node));
    const gesture = this.change(start, (dx, dy) => {
      const moved = updateNodes(this.board, ids, (node) => ({ x: node.x + dx, y: node.y + dy }));
      // Cards keep following the pointer; columns make room for them.
      return columnMoves ? layoutColumns(moved) : layoutColumns(moved, ids);
    });
    gesture.end = (moved) => { if (!moved) this.select([id]); };
    return gesture;
  }

  private resize(start: PointerEvent, handle: Handle): Gesture {
    const [id = ""] = this.selection;
    return this.change(start, (dx, dy) => layoutColumns(resizeNode(this.board, id, handle, dx, dy)));
  }

  private connect(start: PointerEvent, fromSide: Side): Gesture {
    const [fromId] = this.selection;
    const from = this.node(fromId);
    let target: { node: CanvasNode; side: Side } | null = null;
    return {
      start,
      moved: false,
      move: (event) => {
        if (!from) return;
        const point = this.worldPoint(event);
        const node = this.nodeAt(point);
        target = node && node.id !== from.id ? { node, side: nearestSide(node, point) } : null;
        const to = target?.node ?? { ...point, width: 0, height: 0 };
        this.renderer.showDraft(edgeCurve(from, fromSide, to, target?.side).path);
      },
      end: () => {
        if (!from || !target) return;
        const id = createId();
        this.commit(addEdge(this.board, {
          id, fromNode: from.id, fromSide, toNode: target.node.id, toSide: target.side,
        }));
        this.select([], id);
      },
    };
  }

  /** The topmost card at a point; groups lie below all other cards. */
  private nodeAt({ x, y }: Point): CanvasNode | undefined {
    const hits = this.nodes().filter((node) => contains(node, { x, y, width: 0, height: 0 }));
    return hits.findLast((node) => node.type !== "group") ?? hits.at(-1);
  }

  private selectArea(start: PointerEvent): Gesture {
    const from = this.worldPoint(start);
    const kept = start.shiftKey ? [...this.selection] : [];
    this.select(kept);
    return {
      start,
      moved: false,
      move: (event) => {
        const area = rectBetween(from, this.worldPoint(event));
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

const nodeIdAt = (target: Element): string | undefined => target.closest<HTMLElement>(".vb-node")?.dataset.id;

/** Text fields and long selected cards scroll their own content. */
function scrollsItself(target: Element): boolean {
  const scroller = target.closest(".vb-editor, .vb-node.is-only-selected .vb-content");
  return scroller !== null && scroller.scrollHeight > scroller.clientHeight;
}
