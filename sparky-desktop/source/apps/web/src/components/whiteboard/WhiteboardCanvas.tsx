import {
  ArrowUpRight,
  Circle,
  Hand,
  Maximize2,
  Minus,
  MousePointer2,
  Pencil,
  Square,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  Whiteboard,
  WhiteboardCamera,
  WhiteboardElement,
  WhiteboardTone,
} from "@sparky/contracts";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@sparky/client-runtime/state/runtime";

import { toastManager } from "~/components/ui/toast";
import { serverEnvironment } from "~/state/server";
import { usePrimaryEnvironment } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";
import { cn } from "~/lib/utils";

import {
  boundsOfElements,
  buildShape,
  clampZoom,
  createElementId,
  GRID_STEP,
  hitTest,
  MAX_ZOOM,
  MIN_ZOOM,
  screenToWorld,
  strokePath,
  TEXT_FONT_SIZE,
  TONE_CLASS,
  translateElement,
  worldToScreen,
  zoomAt,
  type WhiteboardTool,
} from "./whiteboardGeometry";

const SAVE_DELAY_MS = 600;
const HIT_TOLERANCE_PX = 6;
const STROKE_WIDTH = 1.25;

const TOOLS: ReadonlyArray<{
  readonly tool: WhiteboardTool;
  readonly label: string;
  readonly shortcut: string;
  readonly Icon: typeof Square;
}> = [
  { tool: "select", label: "Select", shortcut: "V", Icon: MousePointer2 },
  { tool: "hand", label: "Pan", shortcut: "H", Icon: Hand },
  { tool: "rectangle", label: "Rectangle", shortcut: "R", Icon: Square },
  { tool: "ellipse", label: "Ellipse", shortcut: "O", Icon: Circle },
  { tool: "line", label: "Line", shortcut: "L", Icon: Minus },
  { tool: "arrow", label: "Arrow", shortcut: "A", Icon: ArrowUpRight },
  { tool: "pen", label: "Pen", shortcut: "P", Icon: Pencil },
  { tool: "text", label: "Text", shortcut: "T", Icon: Type },
];

const TOOL_BY_KEY: Readonly<Record<string, WhiteboardTool>> = Object.fromEntries(
  TOOLS.map((entry) => [entry.shortcut.toLowerCase(), entry.tool]),
);

const TONES: ReadonlyArray<{ readonly tone: WhiteboardTone; readonly swatch: string }> = [
  { tone: "ink", swatch: "bg-foreground" },
  { tone: "muted", swatch: "bg-muted-foreground" },
  { tone: "accent", swatch: "bg-primary" },
];

type ShapeTool = "rectangle" | "ellipse" | "line" | "arrow";

type Interaction =
  | {
      readonly kind: "pan";
      readonly origin: { x: number; y: number };
      readonly camera: WhiteboardCamera;
    }
  | {
      readonly kind: "move";
      readonly origin: { x: number; y: number };
      readonly originals: ReadonlyArray<WhiteboardElement>;
    }
  | {
      readonly kind: "shape";
      readonly tool: ShapeTool;
      readonly start: { x: number; y: number };
      readonly id: string;
    }
  | { readonly kind: "pen"; readonly id: string };

interface Editing {
  readonly mode: "new" | "edit";
  readonly id: string | null;
  readonly at: { readonly x: number; readonly y: number };
  readonly value: string;
  readonly tone: WhiteboardTone;
}

interface WhiteboardCanvasProps {
  readonly environmentId: NonNullable<ReturnType<typeof usePrimaryEnvironment>>["environmentId"];
  readonly board: Whiteboard;
  readonly onSaved: () => void;
}

function localPoint(element: Element, clientX: number, clientY: number): { x: number; y: number } {
  const rect = element.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

export function WhiteboardCanvas({ environmentId, board, onSaved }: WhiteboardCanvasProps) {
  const [title, setTitle] = useState(board.title);
  const [elements, setElements] = useState<WhiteboardElement[]>([...board.elements]);
  const [camera, setCamera] = useState<WhiteboardCamera>({ ...board.camera });
  const [tool, setTool] = useState<WhiteboardTool>("select");
  const [tone, setTone] = useState<WhiteboardTone>("ink");
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [draft, setDraft] = useState<WhiteboardElement | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const interactionRef = useRef<Interaction | null>(null);
  const draftRef = useRef<WhiteboardElement | null>(null);
  const editingRef = useRef<Editing | null>(null);

  const updateWhiteboard = useAtomCommand(serverEnvironment.whiteboardUpdate, {
    reportFailure: false,
  });

  // Saving: every change marks the board dirty; a short debounce coalesces
  // drags into a single RPC, and unmounting flushes any pending change.
  const snapshotRef = useRef({ title, elements, camera });
  const dirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const skipFirstSaveRef = useRef(true);
  const onSavedRef = useRef(onSaved);

  const flush = useCallback(async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const snapshot = snapshotRef.current;
    const result = await updateWhiteboard({
      environmentId,
      input: {
        id: board.id,
        title: snapshot.title,
        elements: snapshot.elements,
        camera: snapshot.camera,
      },
    });
    if (result._tag === "Success") {
      onSavedRef.current();
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      const cause = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: "Unable to save whiteboard",
        description: cause instanceof Error ? cause.message : "The whiteboard could not be saved.",
      });
    }
  }, [board.id, environmentId, updateWhiteboard]);

  const flushRef = useRef(flush);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  useEffect(() => {
    snapshotRef.current = { title, elements, camera };
    if (skipFirstSaveRef.current) {
      skipFirstSaveRef.current = false;
      return;
    }
    dirtyRef.current = true;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      void flushRef.current();
    }, SAVE_DELAY_MS);
  }, [title, elements, camera]);

  useEffect(() => {
    return () => {
      void flushRef.current();
    };
  }, []);

  // Wheel: plain scroll pans (trackpad friendly); ctrl or cmd plus scroll zooms
  // around the pointer. Attached natively so preventDefault works.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const point = localPoint(svg, event.clientX, event.clientY);
        setCamera((current) =>
          zoomAt(current, point, current.zoom * Math.exp(-event.deltaY * 0.0015)),
        );
        return;
      }
      setCamera((current) => ({
        x: current.x + event.deltaX / current.zoom,
        y: current.y + event.deltaY / current.zoom,
        zoom: current.zoom,
      }));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  const selectedElements = elements.filter((element) => selectedIds.has(element.id));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (editingRef.current) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        setSpaceHeld(true);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.key === "Delete" || event.key === "Backspace") && selectedIds.size > 0) {
        event.preventDefault();
        setElements((previous) => previous.filter((element) => !selectedIds.has(element.id)));
        setSelectedIds(new Set());
        return;
      }
      if (event.key === "Escape") {
        setSelectedIds(new Set());
        return;
      }
      const nextTool = TOOL_BY_KEY[event.key.toLowerCase()];
      if (nextTool) setTool(nextTool);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpaceHeld(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [selectedIds]);

  const setDraftValue = (value: WhiteboardElement | null) => {
    draftRef.current = value;
    setDraft(value);
  };

  const beginEditing = (next: Editing) => {
    editingRef.current = next;
    setEditing(next);
  };

  const updateEditingValue = (value: string) => {
    const current = editingRef.current;
    if (!current) return;
    const next = { ...current, value };
    editingRef.current = next;
    setEditing(next);
  };

  const commitEditing = () => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null;
    setEditing(null);
    const text = current.value.trim();
    if (current.mode === "new") {
      if (!text) return;
      const id = createElementId();
      setElements((previous) => [
        ...previous,
        { id, type: "text", x: current.at.x, y: current.at.y, text, tone: current.tone },
      ]);
      setSelectedIds(new Set([id]));
      return;
    }
    if (!current.id) return;
    const editedId = current.id;
    if (!text) {
      setElements((previous) => previous.filter((element) => element.id !== editedId));
      setSelectedIds(new Set());
      return;
    }
    setElements((previous) =>
      previous.map((element) =>
        element.id === editedId && element.type === "text" ? { ...element, text } : element,
      ),
    );
  };

  const cancelEditing = () => {
    editingRef.current = null;
    setEditing(null);
  };

  const screenPointOf = (event: { clientX: number; clientY: number }) => {
    const svg = svgRef.current;
    return svg ? localPoint(svg, event.clientX, event.clientY) : { x: 0, y: 0 };
  };

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (editingRef.current) commitEditing();
    const screen = screenPointOf(event);
    const world = screenToWorld(camera, screen);
    const panning = event.button === 1 || spaceHeld || tool === "hand";
    if (panning) {
      interactionRef.current = { kind: "pan", origin: screen, camera };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (event.button !== 0) return;

    if (tool === "select") {
      const hit = hitTest(elements, world, HIT_TOLERANCE_PX / camera.zoom);
      if (!hit) {
        setSelectedIds(new Set());
        interactionRef.current = { kind: "pan", origin: screen, camera };
        event.currentTarget.setPointerCapture(event.pointerId);
        return;
      }
      let nextIds: Set<string>;
      if (event.shiftKey) {
        nextIds = new Set(selectedIds);
        if (nextIds.has(hit.id)) nextIds.delete(hit.id);
        else nextIds.add(hit.id);
      } else {
        nextIds = selectedIds.has(hit.id) ? new Set(selectedIds) : new Set([hit.id]);
      }
      setSelectedIds(nextIds);
      if (!nextIds.has(hit.id)) return;
      interactionRef.current = {
        kind: "move",
        origin: world,
        originals: elements.filter((element) => nextIds.has(element.id)),
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    if (tool === "text") {
      beginEditing({ mode: "new", id: null, at: world, value: "", tone });
      return;
    }

    if (tool === "pen") {
      const id = createElementId();
      setDraftValue({ id, type: "stroke", points: [world], tone });
      interactionRef.current = { kind: "pen", id };
    } else {
      const id = createElementId();
      setDraftValue(buildShape(tool, world, world, id, tone));
      interactionRef.current = { kind: "shape", tool, start: world, id };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const interaction = interactionRef.current;
    if (!interaction) return;
    const screen = screenPointOf(event);
    if (interaction.kind === "pan") {
      const dx = screen.x - interaction.origin.x;
      const dy = screen.y - interaction.origin.y;
      setCamera({
        x: interaction.camera.x - dx / interaction.camera.zoom,
        y: interaction.camera.y - dy / interaction.camera.zoom,
        zoom: interaction.camera.zoom,
      });
      return;
    }
    const world = screenToWorld(camera, screen);
    if (interaction.kind === "move") {
      const dx = world.x - interaction.origin.x;
      const dy = world.y - interaction.origin.y;
      const moved = new Map(
        interaction.originals.map((element) => [element.id, translateElement(element, dx, dy)]),
      );
      setElements((previous) => previous.map((element) => moved.get(element.id) ?? element));
      return;
    }
    if (interaction.kind === "shape") {
      setDraftValue(buildShape(interaction.tool, interaction.start, world, interaction.id, tone));
      return;
    }
    const current = draftRef.current;
    if (!current || current.type !== "stroke") return;
    const last = current.points[current.points.length - 1];
    if (last && Math.hypot(world.x - last.x, world.y - last.y) < 1 / camera.zoom) return;
    setDraftValue({ ...current, points: [...current.points, world] });
  };

  const handlePointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    const interaction = interactionRef.current;
    interactionRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!interaction || (interaction.kind !== "shape" && interaction.kind !== "pen")) return;
    const finished = draftRef.current;
    setDraftValue(null);
    if (!finished) return;
    const bounds = boundsOfElements([finished]);
    const isSignificant =
      finished.type === "stroke"
        ? finished.points.length >= 2
        : bounds !== null && bounds.width + bounds.height >= 2;
    if (!isSignificant) return;
    setElements((previous) => [...previous, finished]);
    setSelectedIds(new Set([finished.id]));
  };

  const handleDoubleClick = (event: ReactMouseEvent<SVGSVGElement>) => {
    const world = screenToWorld(camera, screenPointOf(event));
    const hit = hitTest(elements, world, HIT_TOLERANCE_PX / camera.zoom);
    if (!hit || hit.type !== "text") return;
    interactionRef.current = null;
    beginEditing({
      mode: "edit",
      id: hit.id,
      at: { x: hit.x, y: hit.y },
      value: hit.text,
      tone: hit.tone,
    });
  };

  const changeTone = (nextTone: WhiteboardTone) => {
    setTone(nextTone);
    if (selectedIds.size === 0) return;
    setElements((previous) =>
      previous.map((element) =>
        selectedIds.has(element.id) ? { ...element, tone: nextTone } : element,
      ),
    );
  };

  const deleteSelected = () => {
    if (selectedIds.size === 0) return;
    setElements((previous) => previous.filter((element) => !selectedIds.has(element.id)));
    setSelectedIds(new Set());
  };

  const zoomBy = (factor: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const center = { x: rect.width / 2, y: rect.height / 2 };
    setCamera((current) => zoomAt(current, center, current.zoom * factor));
  };

  const fitToContent = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const bounds = boundsOfElements(elements);
    if (!bounds) {
      setCamera({ x: -rect.width / 2, y: -rect.height / 2, zoom: 1 });
      return;
    }
    const padding = 80;
    const zoom = clampZoom(
      Math.min(
        (rect.width - padding * 2) / Math.max(bounds.width, 1),
        (rect.height - padding * 2) / Math.max(bounds.height, 1),
        1,
      ),
    );
    setCamera({
      x: bounds.x + bounds.width / 2 - rect.width / 2 / zoom,
      y: bounds.y + bounds.height / 2 - rect.height / 2 / zoom,
      zoom,
    });
  };

  const zoom = camera.zoom;
  const gridStep = GRID_STEP * zoom;
  const gridOffsetX = (((-camera.x * zoom) % gridStep) + gridStep) % gridStep;
  const gridOffsetY = (((-camera.y * zoom) % gridStep) + gridStep) % gridStep;
  const gridId = `wb-grid-${board.id}`;
  const selectionBounds = boundsOfElements(selectedElements);
  const editingId = editing?.mode === "edit" ? editing.id : null;
  const editingAt = editing ? worldToScreen(camera, editing.at) : null;

  const cursorClass =
    spaceHeld || tool === "hand"
      ? "cursor-grab"
      : tool === "text"
        ? "cursor-text"
        : tool === "select"
          ? "cursor-default"
          : "cursor-crosshair";

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden bg-background">
      <svg
        ref={svgRef}
        className={cn("absolute inset-0 h-full w-full touch-none select-none", cursorClass)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        role="application"
        aria-label={`Whiteboard: ${title}`}
      >
        <defs>
          <pattern
            id={gridId}
            patternUnits="userSpaceOnUse"
            x={gridOffsetX}
            y={gridOffsetY}
            width={gridStep}
            height={gridStep}
          >
            <circle
              cx={0}
              cy={0}
              r={0.9}
              fill="currentColor"
              className="text-muted-foreground/35"
            />
          </pattern>
          {TONES.map(({ tone: markerTone }) => (
            <marker
              key={markerTone}
              id={`wb-arrow-${markerTone}`}
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M0 0 L8 4 L0 8 z" fill="currentColor" className={TONE_CLASS[markerTone]} />
            </marker>
          ))}
        </defs>
        <rect width="100%" height="100%" fill={`url(#${gridId})`} />
        <g transform={`scale(${zoom}) translate(${-camera.x} ${-camera.y})`}>
          {elements.map((element) =>
            element.id === editingId ? null : <ElementView key={element.id} element={element} />,
          )}
          {draft ? <ElementView element={draft} /> : null}
          {selectionBounds ? (
            <rect
              x={selectionBounds.x - 4}
              y={selectionBounds.y - 4}
              width={selectionBounds.width + 8}
              height={selectionBounds.height + 8}
              rx={2}
              fill="none"
              stroke="currentColor"
              strokeWidth={1}
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
              className="text-primary"
            />
          ) : null}
        </g>
      </svg>

      {elements.length === 0 && !draft && !editing ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          Choose a tool to start drawing.
        </div>
      ) : null}

      {editing && editingAt ? (
        <input
          autoFocus
          aria-label="Text"
          value={editing.value}
          onChange={(event) => updateEditingValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitEditing();
            } else if (event.key === "Escape") {
              event.preventDefault();
              cancelEditing();
            }
          }}
          onBlur={commitEditing}
          className={cn(
            "absolute z-10 min-w-[4ch] border-0 bg-transparent p-0 font-sans outline-none",
            TONE_CLASS[editing.tone],
          )}
          style={{
            left: editingAt.x,
            top: editingAt.y,
            fontSize: TEXT_FONT_SIZE * zoom,
            lineHeight: 1.3,
          }}
        />
      ) : null}

      <input
        aria-label="Whiteboard title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Untitled whiteboard"
        className="absolute left-3 top-3 z-10 w-64 max-w-[40%] border-0 border-b border-transparent bg-transparent px-0 py-0.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-border"
      />

      <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-border bg-background p-1">
        {TOOLS.map(({ tool: entryTool, label, shortcut, Icon }) => (
          <button
            key={entryTool}
            type="button"
            aria-label={label}
            aria-pressed={tool === entryTool}
            title={`${label} (${shortcut})`}
            onClick={() => setTool(entryTool)}
            className={cn(
              "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              tool === entryTool && "bg-accent text-foreground",
            )}
          >
            <Icon className="size-4" strokeWidth={1.5} />
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        {TONES.map(({ tone: entryTone, swatch }) => (
          <button
            key={entryTone}
            type="button"
            aria-label={`${entryTone} color`}
            aria-pressed={tone === entryTone}
            title={`${entryTone} color`}
            onClick={() => changeTone(entryTone)}
            className={cn(
              "size-4 rounded-full border border-border",
              swatch,
              tone === entryTone && "ring-1 ring-ring ring-offset-1 ring-offset-background",
            )}
          />
        ))}
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        <button
          type="button"
          aria-label="Delete selected"
          title="Delete selected (Delete)"
          disabled={selectedIds.size === 0}
          onClick={deleteSelected}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
        >
          <Trash2 className="size-4" strokeWidth={1.5} />
        </button>
      </div>

      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-0.5 rounded-lg border border-border bg-background p-1 text-xs text-muted-foreground">
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => zoomBy(1 / 1.25)}
          disabled={zoom <= MIN_ZOOM}
          className="flex size-7 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
        >
          <ZoomOut className="size-4" strokeWidth={1.5} />
        </button>
        <span className="w-12 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => zoomBy(1.25)}
          disabled={zoom >= MAX_ZOOM}
          className="flex size-7 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
        >
          <ZoomIn className="size-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label="Fit to content"
          title="Fit to content"
          onClick={fitToContent}
          className="flex size-7 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-foreground"
        >
          <Maximize2 className="size-4" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

function ElementView({ element }: { readonly element: WhiteboardElement }) {
  const toneClass = TONE_CLASS[element.tone];
  switch (element.type) {
    case "rectangle":
      return (
        <rect
          x={element.x}
          y={element.y}
          width={element.width}
          height={element.height}
          rx={2}
          fill="none"
          stroke="currentColor"
          strokeWidth={STROKE_WIDTH}
          vectorEffect="non-scaling-stroke"
          className={toneClass}
        />
      );
    case "ellipse":
      return (
        <ellipse
          cx={element.x + element.width / 2}
          cy={element.y + element.height / 2}
          rx={element.width / 2}
          ry={element.height / 2}
          fill="none"
          stroke="currentColor"
          strokeWidth={STROKE_WIDTH}
          vectorEffect="non-scaling-stroke"
          className={toneClass}
        />
      );
    case "line":
      return (
        <line
          x1={element.start.x}
          y1={element.start.y}
          x2={element.end.x}
          y2={element.end.y}
          stroke="currentColor"
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className={toneClass}
        />
      );
    case "arrow":
      return (
        <line
          x1={element.start.x}
          y1={element.start.y}
          x2={element.end.x}
          y2={element.end.y}
          stroke="currentColor"
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          markerEnd={`url(#wb-arrow-${element.tone})`}
          className={toneClass}
        />
      );
    case "stroke":
      return (
        <path
          d={strokePath(element.points)}
          fill="none"
          stroke="currentColor"
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          className={toneClass}
        />
      );
    case "text":
      return (
        <text
          x={element.x}
          y={element.y}
          fill="currentColor"
          fontSize={TEXT_FONT_SIZE}
          dominantBaseline="hanging"
          className={cn("font-sans", toneClass)}
        >
          {element.text}
        </text>
      );
  }
}
