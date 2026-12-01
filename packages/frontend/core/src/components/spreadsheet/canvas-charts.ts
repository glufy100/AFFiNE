import {
  type CanvasViewport,
  type Placement,
  type Position,
  positionCanvasCard,
} from './canvas-layout';
import { renderChart } from './chart-image';
import { chartPrefix, chartsIn, chartSnapshot } from './chart-model';
import { calculateSheet, coordinates, type SheetMap } from './model';

const chartPlacementPrefix = 'canvas:';

type ChartCard = {
  node: HTMLElement;
  title: HTMLElement;
  body: HTMLElement;
  preview?: Placement;
};

function placementKey(chart: string) {
  return chartPlacementPrefix + chart;
}

function readPlacement(map: SheetMap, chart: string): Placement | undefined {
  const raw = map.get(placementKey(chart));
  if (!raw) return undefined;
  try {
    const { x, y, width, height } = JSON.parse(raw);
    if (
      [x, y, width, height].every(Number.isFinite) &&
      width >= 240 &&
      height >= 160
    )
      return { x, y, width, height };
  } catch {
    // Invalid saved chart placements are ignored.
  }
  return undefined;
}

export function placeCanvasChart(
  map: SheetMap,
  chart: string,
  center: Position
) {
  if (!map.has(chart) || readPlacement(map, chart)) return;
  let existing = 0;
  for (const key of map.keys()) {
    if (key.startsWith(chartPlacementPrefix + chartPrefix)) existing++;
  }
  const offset = (existing % 8) * 26;
  map.set(
    placementKey(chart),
    JSON.stringify({
      x: center[0] - 220 + offset,
      y: center[1] - 140 + offset,
      width: 440,
      height: 280,
    })
  );
}

export function removeCanvasChart(map: SheetMap, chart: string) {
  map.delete(placementKey(chart));
}

export function mountCanvasCharts(
  background: HTMLElement,
  viewport: CanvasViewport,
  map: SheetMap,
  readonly: boolean
) {
  const layer = document.createElement('div');
  layer.className = 'spreadsheet-canvas-layer spreadsheet-canvas-charts';
  const cards = new Map<string, ChartCard>();
  background.append(layer);

  function layout() {
    for (const [key, card] of cards) {
      const current = card.preview ?? readPlacement(map, key);
      if (current) positionCanvasCard(layer, card.node, viewport, current);
    }
  }

  function write(key: string, placement: Placement) {
    if (!readonly && map.has(key) && map.has(placementKey(key)))
      map.set(placementKey(key), JSON.stringify(placement));
  }

  function makeButton(text: string, label: string) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'spreadsheet-action';
    button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    return button;
  }

  function createCard(key: string) {
    const node = document.createElement('section');
    node.className = 'spreadsheet-canvas-card spreadsheet-canvas-chart';
    node.dataset.chartKey = key;
    node.contentEditable = 'false';
    const header = document.createElement('header');
    const title = document.createElement('strong');
    const body = document.createElement('div');
    body.className = 'spreadsheet-canvas-chart-body';
    header.append(title);
    node.append(header, body);
    const card: ChartCard = { node, title, body };

    function attachGesture(
      handle: HTMLElement,
      resize: boolean,
      grip?: HTMLButtonElement
    ) {
      function hitsOtherButton(target: EventTarget | null) {
        const button =
          target instanceof Element ? target.closest('button') : null;
        return button && button !== grip && button !== handle;
      }
      let gesture:
        | { pointer: number; point: Position; original: Placement }
        | undefined;
      const change = (original: Placement, dx: number, dy: number) =>
        resize
          ? {
              ...original,
              width: Math.max(240, original.width + dx),
              height: Math.max(160, original.height + dy),
            }
          : { ...original, x: original.x + dx, y: original.y + dy };
      handle.onpointerdown = event => {
        if (event.button !== 0 || hitsOtherButton(event.target)) return;
        const original = readPlacement(map, key);
        if (!original) return;
        gesture = {
          pointer: event.pointerId,
          point: viewport.toModelCoordFromClientCoord([
            event.clientX,
            event.clientY,
          ]),
          original,
        };
        handle.setPointerCapture?.(event.pointerId);
        event.preventDefault();
      };
      handle.onpointermove = event => {
        if (!gesture || event.pointerId !== gesture.pointer) return;
        const [x, y] = viewport.toModelCoordFromClientCoord([
          event.clientX,
          event.clientY,
        ]);
        card.preview = change(
          gesture.original,
          x - gesture.point[0],
          y - gesture.point[1]
        );
        layout();
      };
      handle.onpointerup = event => {
        if (!gesture || event.pointerId !== gesture.pointer) return;
        const original = gesture.original;
        const preview = card.preview;
        gesture = undefined;
        card.preview = undefined;
        const current = readPlacement(map, key);
        if (current && preview) {
          const next = resize
            ? change(
                current,
                preview.width - original.width,
                preview.height - original.height
              )
            : change(current, preview.x - original.x, preview.y - original.y);
          write(key, next);
        }
        layout();
      };
      handle.onlostpointercapture = handle.onpointercancel = () => {
        gesture = undefined;
        card.preview = undefined;
        layout();
      };
      handle.onkeydown = event => {
        if (hitsOtherButton(event.target)) return;
        const directions: Record<string, Position> = {
          ArrowLeft: [-12, 0],
          ArrowRight: [12, 0],
          ArrowUp: [0, -12],
          ArrowDown: [0, 12],
        };
        const delta = directions[event.key];
        const current = readPlacement(map, key);
        if (!delta || !current) return;
        event.preventDefault();
        write(key, change(current, ...delta));
      };
    }

    if (!readonly) {
      const move = makeButton('⠿', 'Déplacer le graphique');
      move.classList.add('spreadsheet-chart-move');
      header.prepend(move);
      const remove = makeButton('×', 'Retirer le graphique du canevas');
      remove.onclick = () => removeCanvasChart(map, key);
      header.append(remove);
      const resize = makeButton('', 'Redimensionner le graphique');
      resize.className = 'spreadsheet-canvas-resize';
      node.append(resize);
      attachGesture(header, false, move);
      attachGesture(resize, true);
    }
    for (const event of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'mousedown',
      'mouseup',
      'click',
      'dblclick',
      'keydown',
      'keyup',
      'touchstart',
      'touchmove',
      'touchend',
    ]) {
      node.addEventListener(event, event => event.stopPropagation());
    }
    layer.append(node);
    cards.set(key, card);
    return card;
  }

  function refresh() {
    const calculate = calculateSheet(map);
    const active = new Set<string>();
    for (const { key, chart } of chartsIn(map)) {
      if (!readPlacement(map, key)) continue;
      active.add(key);
      const card = cards.get(key) ?? createCard(key);
      const snapshot = chartSnapshot(chart, calculate);
      card.title.textContent = snapshot.title || 'Graphique';
      card.body.replaceChildren(renderChart(snapshot));
    }
    for (const [key, card] of cards) {
      if (active.has(key)) continue;
      card.node.remove();
      cards.delete(key);
    }
    layout();
  }

  const update = (event: { keysChanged: Set<string> }) => {
    if (
      [...event.keysChanged].some(
        key =>
          key.startsWith(chartPrefix) ||
          key.startsWith(chartPlacementPrefix) ||
          coordinates(key)
      )
    )
      refresh();
  };
  map.observe(update);
  const subscription = viewport.viewportUpdated.subscribe(layout);
  refresh();
  return () => {
    subscription.unsubscribe();
    map.unobserve(update);
    layer.remove();
  };
}
