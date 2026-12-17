import type {
  WhiteboardCamera,
  WhiteboardElement,
  WhiteboardPoint,
  WhiteboardTone,
} from "@sparky/contracts";

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
export const GRID_STEP = 24;
export const TEXT_FONT_SIZE = 16;

export type WhiteboardTool =
  | "select"
  | "hand"
  | "rectangle"
  | "ellipse"
  | "line"
  | "arrow"
  | "pen"
  | "text";

export interface WhiteboardBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Tone classes set the element color; strokes and fills use currentColor. */
export const TONE_CLASS: Readonly<Record<WhiteboardTone, string>> = {
  ink: "text-foreground",
  muted: "text-muted-foreground",
  accent: "text-primary",
};

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** The camera x/y is the canvas point at the top-left corner of the viewport. */
export function screenToWorld(
  camera: WhiteboardCamera,
  point: WhiteboardPoint,
): WhiteboardPoint {
  return { x: point.x / camera.zoom + camera.x, y: point.y / camera.zoom + camera.y };
}

export function worldToScreen(
  camera: WhiteboardCamera,
  point: WhiteboardPoint,
): WhiteboardPoint {
  return { x: (point.x - camera.x) * camera.zoom, y: (point.y - camera.y) * camera.zoom };
}

/** Zooms while keeping the canvas point under the screen point fixed. */
export function zoomAt(
  camera: WhiteboardCamera,
  screenPoint: WhiteboardPoint,
  nextZoom: number,
): WhiteboardCamera {
  const zoom = clampZoom(nextZoom);
  const world = screenToWorld(camera, screenPoint);
  return {
    x: world.x - screenPoint.x / zoom,
    y: world.y - screenPoint.y / zoom,
    zoom,
  };
}

export function createElementId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Builds a rectangle or ellipse, or a line or arrow, from a drag start and end. */
export function buildShape(
  tool: "rectangle" | "ellipse" | "line" | "arrow",
  start: WhiteboardPoint,
  end: WhiteboardPoint,
  id: string,
  tone: WhiteboardTone,
): WhiteboardElement {
  if (tool === "line" || tool === "arrow") {
    return { id, type: tool, start, end, tone };
  }
  return {
    id,
    type: tool,
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
    tone,
  };
}

export function textBounds(text: string, x: number, y: number): WhiteboardBounds {
  return {
    x,
    y,
    width: Math.max(8, text.length * TEXT_FONT_SIZE * 0.55),
    height: TEXT_FONT_SIZE * 1.3,
  };
}

export function elementBounds(element: WhiteboardElement): WhiteboardBounds {
  switch (element.type) {
    case "rectangle":
    case "ellipse":
      return { x: element.x, y: element.y, width: element.width, height: element.height };
    case "line":
    case "arrow":
      return boundsOfPoints([element.start, element.end]);
    case "stroke":
      return boundsOfPoints(element.points);
    case "text":
      return textBounds(element.text, element.x, element.y);
  }
}

export function boundsOfElements(elements: ReadonlyArray<WhiteboardElement>): WhiteboardBounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const element of elements) {
    const box = elementBounds(element);
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function boundsOfPoints(points: ReadonlyArray<WhiteboardPoint>): WhiteboardBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function distanceToSegment(
  point: WhiteboardPoint,
  start: WhiteboardPoint,
  end: WhiteboardPoint,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

/** Returns the topmost element under a canvas point, with tolerance in canvas units. */
export function hitTest(
  elements: ReadonlyArray<WhiteboardElement>,
  point: WhiteboardPoint,
  tolerance: number,
): WhiteboardElement | null {
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    const element = elements[index]!;
    if (element.type === "line" || element.type === "arrow") {
      if (distanceToSegment(point, element.start, element.end) <= tolerance) return element;
      continue;
    }
    if (element.type === "stroke") {
      for (let i = 1; i < element.points.length; i += 1) {
        if (distanceToSegment(point, element.points[i - 1]!, element.points[i]!) <= tolerance) {
          return element;
        }
      }
      continue;
    }
    const box = elementBounds(element);
    if (
      point.x >= box.x - tolerance &&
      point.x <= box.x + box.width + tolerance &&
      point.y >= box.y - tolerance &&
      point.y <= box.y + box.height + tolerance
    ) {
      return element;
    }
  }
  return null;
}

export function translateElement(
  element: WhiteboardElement,
  dx: number,
  dy: number,
): WhiteboardElement {
  switch (element.type) {
    case "rectangle":
    case "ellipse":
    case "text":
      return { ...element, x: element.x + dx, y: element.y + dy };
    case "line":
    case "arrow":
      return {
        ...element,
        start: { x: element.start.x + dx, y: element.start.y + dy },
        end: { x: element.end.x + dx, y: element.end.y + dy },
      };
    case "stroke":
      return {
        ...element,
        points: element.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
      };
  }
}

/** Smooth polyline through the points using quadratic midpoints. */
export function strokePath(points: ReadonlyArray<WhiteboardPoint>): string {
  const first = points[0];
  if (!first) return "";
  if (points.length === 1) return `M${first.x} ${first.y} L${first.x + 0.01} ${first.y}`;
  let d = `M${first.x} ${first.y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const current = points[i]!;
    const next = points[i + 1]!;
    const midX = (current.x + next.x) / 2;
    const midY = (current.y + next.y) / 2;
    d += ` Q${current.x} ${current.y} ${midX} ${midY}`;
  }
  const last = points[points.length - 1]!;
  d += ` L${last.x} ${last.y}`;
  return d;
}
