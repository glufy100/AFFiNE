export type Position = [number, number];
export type Placement = { x: number; y: number; width: number; height: number };
export type CanvasViewport = {
  left: number;
  top: number;
  zoom: number;
  viewScale?: number;
  toModelCoordFromClientCoord(point: Position): Position;
  toViewCoord(x: number, y: number): Position;
  viewportUpdated: {
    subscribe(callback: () => void): { unsubscribe(): void };
  };
};

export function positionCanvasCard(
  layer: HTMLElement,
  card: HTMLElement,
  viewport: CanvasViewport,
  placement: Placement
) {
  const bounds = layer.getBoundingClientRect();
  const [x, y] = viewport.toViewCoord(placement.x, placement.y);
  const scale = viewport.zoom * (viewport.viewScale ?? 1);
  card.style.width = `${placement.width}px`;
  card.style.height = `${placement.height}px`;
  card.style.transform = `translate(${x + viewport.left - bounds.left}px, ${y + viewport.top - bounds.top}px) scale(${scale})`;
}

// Both kinds of floating objects move in canvas units at every zoom level.
const arrowSteps: Record<string, Position> = {
  ArrowLeft: [-12, 0],
  ArrowRight: [12, 0],
  ArrowUp: [0, -12],
  ArrowDown: [0, 12],
};

export function canvasStep(event: KeyboardEvent) {
  if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey)
    return;
  return arrowSteps[event.key];
}

export function parsePlacement(
  raw: string | undefined,
  minWidth: number,
  minHeight: number
): Placement | undefined {
  if (!raw) return;
  try {
    const { x, y, width, height } = JSON.parse(raw);
    if (
      [x, y, width, height].every(Number.isFinite) &&
      width >= minWidth &&
      height >= minHeight
    ) {
      return { x, y, width, height };
    }
  } catch {
    // Invalid placements should not prevent opening the document.
  }
  return undefined;
}
