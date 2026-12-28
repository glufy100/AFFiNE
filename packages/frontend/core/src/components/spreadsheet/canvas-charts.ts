import './chart-view';

import { downloadBlob } from '@affine/core/utils/resource';
import { I18n } from '@affine/i18n';
import { CloseIcon, DragCursorIcon } from '@blocksuite/icons/lit';

import {
  canvasStep,
  type CanvasViewport,
  parsePlacement,
  type Placement,
  type Position,
  positionCanvasCard,
} from './canvas-layout';
import { isSheetCheckboxKey } from './cell-checkbox';
import { sheetChartData } from './chart-data-view';
import { chartPng, renderChart } from './chart-image';
import { chartFileName, openChartExport } from './chart-interaction';
import { chartFile, chartPrefix, chartsIn, chartSnapshot } from './chart-model';
import { type ChartPlacementActions, mountChartDialog } from './chart-panel';
import { sheetButton, sheetIconButton } from './controls';
import { chartReference, onProjection, protectedChart } from './live-values';
import { calculateSheet, coordinates, type SheetMap } from './model';
import { editSheet } from './sheet-history';

type ChartView = 'canvas' | 'sheet';

type ChartCard = {
  node: HTMLElement;
  content: HTMLElementTagNameMap['affine-chart-view'];
  move?: HTMLElement;
  remove?: HTMLElement;
  preview?: Placement;
};

// A chart has one data definition and a separate position in each view.
// Removing it from the canvas must leave its sheet placement intact.
function placementKey(chart: string, view: ChartView) {
  return `${view}:${chart}`;
}

function readPlacement(
  map: SheetMap,
  chart: string,
  view: ChartView
): Placement | undefined {
  return parsePlacement(map.get(placementKey(chart, view)), 240, 160);
}

export function placeCanvasChart(
  map: SheetMap,
  chart: string,
  center: Position
) {
  placeChart(map, chart, 'canvas', center, 440, 280);
}

export function placeSheetChart(
  map: SheetMap,
  chart: string,
  viewport: CanvasViewport,
  bounds: HTMLElement
) {
  const width = Math.max(240, Math.min(440, bounds.clientWidth - 36));
  const height = Math.max(160, Math.min(280, bounds.clientHeight - 36));
  const center = viewport.toModelCoordFromClientCoord([
    viewport.left + Math.max(width / 2 + 8, bounds.clientWidth * 0.6),
    viewport.top + Math.max(height / 2 + 8, bounds.clientHeight / 2),
  ]);
  placeChart(map, chart, 'sheet', center, width, height);
}

export function placeChart(
  map: SheetMap,
  chart: string,
  view: ChartView,
  center: Position,
  width: number,
  height: number
) {
  if (!map.has(chart) || readPlacement(map, chart, view)) return;
  let existing = 0;
  for (const key of map.keys()) {
    if (key.startsWith(placementKey(chartPrefix, view))) existing++;
  }
  const offset = (existing % 8) * (view === 'sheet' ? 12 : 26);
  map.set(
    placementKey(chart, view),
    JSON.stringify({
      x: center[0] - width / 2 + offset,
      y: center[1] - height / 2 + offset,
      width,
      height,
    })
  );
}

export function removeCanvasChart(map: SheetMap, chart: string) {
  map.delete(placementKey(chart, 'canvas'));
}

// Only drop the underlying definition when no other view needs it.
// Callers check note references in the document before reaching this point.
export function deleteUnlinkedChart(
  map: SheetMap,
  chart: string,
  verifiedUnused = false
) {
  if (
    (!verifiedUnused && protectedChart(map, chart)) ||
    (!chartReference(map, chart) &&
      !chartsIn(map).some(entry => entry.key === chart)) ||
    map.has(placementKey(chart, 'canvas'))
  )
    return false;
  const remove = () => {
    map.delete(placementKey(chart, 'sheet'));
    map.delete(chart);
  };
  if (map.doc) map.doc.transact(remove);
  else remove();
  return true;
}

export function mountCanvasCharts(
  background: HTMLElement,
  viewport: CanvasViewport,
  map: SheetMap,
  readonly: boolean,
  placement: ChartPlacementActions = {},
  view: ChartView = 'canvas'
) {
  const layer = document.createElement('div');
  layer.className = 'spreadsheet-canvas-layer spreadsheet-canvas-charts';
  const cards = new Map<string, ChartCard>();
  background.append(layer);

  function layout() {
    for (const [key, card] of cards) {
      const current = card.preview ?? readPlacement(map, key, view);
      if (current) positionCanvasCard(layer, card.node, viewport, current);
    }
  }

  function write(key: string, placement: Placement) {
    const placementId = placementKey(key, view);
    if (!readonly && map.has(key) && map.has(placementId))
      editSheet(map, () => map.set(placementId, JSON.stringify(placement)));
  }

  const settings = document.createElement('dialog');
  settings.className = 'spreadsheet-chart-dialog';
  const edit = readonly ? null : mountChartDialog(map);
  function openSettings(key: string) {
    const found = chartsIn(map).find(chart => chart.key === key);
    if (!found) return;
    const snapshot = chartSnapshot(found.chart, calculateSheet(map));
    const svg = renderChart(snapshot);
    const title = document.createElement('h2');
    title.textContent =
      snapshot.title || I18n['com.affine.spreadsheet.chart.name']();
    settings.setAttribute('aria-label', title.textContent);
    const actions = document.createElement('div');
    actions.className = 'spreadsheet-chart-toolbar';
    const status = document.createElement('p');
    status.className = 'spreadsheet-chart-status';
    status.setAttribute('role', 'status');
    const filename = chartFileName(snapshot.title);
    function action(text: string, run: () => void | Promise<void>) {
      const control = sheetButton(text);
      control.onclick = () => {
        Promise.resolve()
          .then(run)
          .catch(() => {
            status.textContent =
              I18n['com.affine.spreadsheet.chart.action-error']();
          });
      };
      actions.append(control);
    }
    action(I18n['com.affine.spreadsheet.chart.export'](), () => {
      settings.close();
      openChartExport(snapshot, cards.get(key)?.content.hiddenCategories);
    });
    action(I18n['com.affine.spreadsheet.chart.export-json'](), async () => {
      try {
        await downloadBlob(
          new Blob([chartFile(snapshot)], { type: 'application/json' }),
          filename + '.json'
        );
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        status.textContent = I18n['com.affine.spreadsheet.chart.export-size']();
      }
    });
    const chart = found.chart;
    if (edit && !chartReference(map, key) && chart.kind === 'range') {
      action(I18n['com.affine.spreadsheet.edit'](), () => {
        settings.close();
        edit.show(key, chart.options);
      });
    }
    if (!readonly && placement.placeInNote) {
      action(I18n['com.affine.spreadsheet.chart.add-to-page'](), async () => {
        await placement.placeInNote?.(key);
        settings.close();
      });
    }
    if (!readonly && view === 'sheet' && placement.placeChart) {
      action(I18n['com.affine.spreadsheet.chart.place-canvas'](), async () => {
        await placement.placeChart?.(key);
        settings.close();
      });
    }
    const { insertChartImage } = placement;
    if (!readonly && insertChartImage) {
      action(I18n['com.affine.spreadsheet.chart.image-page'](), async () => {
        const image = await chartPng(svg);
        await insertChartImage(
          image,
          snapshot.title || I18n['com.affine.spreadsheet.chart.name']()
        );
        settings.close();
      });
    }
    if (!readonly) {
      const linked = () =>
        protectedChart(map, key) ||
        placement.chartInDocument?.(key) ||
        map.has(placementKey(key, view === 'sheet' ? 'canvas' : 'sheet'));
      action(
        linked()
          ? I18n['com.affine.spreadsheet.chart.remove-view']()
          : I18n['com.affine.spreadsheet.chart.delete'](),
        () => {
          const remove = () => {
            if (linked()) {
              map.delete(placementKey(key, view));
              return;
            }
            removeCanvasChart(map, key);
            deleteUnlinkedChart(map, key);
          };
          editSheet(map, remove);
          settings.close();
        }
      );
    }
    action(I18n['com.affine.spreadsheet.close'](), () => settings.close());
    settings.replaceChildren(title, actions, status);
    if (!settings.isConnected) document.body.append(settings);
    if (!settings.open) settings.showModal();
  }

  function createCard(key: string) {
    const node = document.createElement('section');
    node.className = 'spreadsheet-canvas-card spreadsheet-canvas-chart';
    node.dataset.chartKey = key;
    // The edgeless background already is a non-editable island. An explicit
    // contenteditable=false ancestor around a shadow-root input prevents
    // Chromium from dispatching text edits in that island. Preserve the
    // explicit boundary when the actual layer is editable (or in Tableur).
    if (view === 'sheet' || layer.isContentEditable)
      node.contentEditable = 'false';
    const content = document.createElement('affine-chart-view');
    content.toggleAttribute('floating', true);
    if (view === 'canvas') {
      for (const element of [node, content]) {
        element.style.userSelect = 'text';
        element.style.setProperty('-webkit-user-select', 'text');
      }
    }
    node.append(content);
    const card: ChartCard = { node, content };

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
          : {
              ...original,
              x: Math.max(view === 'sheet' ? 0 : -Infinity, original.x + dx),
              y: Math.max(view === 'sheet' ? 0 : -Infinity, original.y + dy),
            };
      handle.onpointerdown = event => {
        if (event.button !== 0 || hitsOtherButton(event.target)) return;
        const original = readPlacement(map, key, view);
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
        const current = readPlacement(map, key, view);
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
        const delta = canvasStep(event);
        const current = readPlacement(map, key, view);
        if (!delta || !current) return;
        event.preventDefault();
        write(key, change(current, ...delta));
      };
    }

    if (!readonly) {
      const move = sheetIconButton(
        I18n['com.affine.spreadsheet.chart.move'](),
        DragCursorIcon({ width: '16', height: '16' })
      );
      move.classList.add('spreadsheet-chart-move');
      card.move = move;
      const remove = sheetIconButton(
        view === 'sheet'
          ? I18n['com.affine.spreadsheet.chart.remove-sheet']()
          : I18n['com.affine.spreadsheet.chart.remove-canvas'](),
        CloseIcon({ width: '16', height: '16' })
      );
      remove.onclick = () =>
        editSheet(map, () => map.delete(placementKey(key, view)));
      card.remove = remove;
      const resize = sheetButton('', undefined, 'spreadsheet-canvas-resize');
      resize.title = I18n['com.affine.spreadsheet.chart.resize']();
      resize.setAttribute('aria-label', resize.title);
      node.append(resize);
      attachGesture(move, false);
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
      'beforeinput',
      'textInput',
      'copy',
      'cut',
      'paste',
      'wheel',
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
    const { placeInNote } = placement;
    const calculate = calculateSheet(map);
    const active = new Set<string>();
    for (const { key, chart } of chartsIn(map)) {
      if (!readPlacement(map, key, view)) continue;
      active.add(key);
      const card = cards.get(key) ?? createCard(key);
      const snapshot = chartSnapshot(chart, calculate);
      card.content.chart = {
        snapshot,
        referenceName: I18n['com.affine.spreadsheet.cell'](),
        readData: () =>
          sheetChartData(
            map,
            key,
            chart,
            readonly,
            () => !readonly && map.has(key) && !!readPlacement(map, key, view),
            'chart:' + view + ':' + key
          ),

        settings:
          edit && !chartReference(map, key) && chart.kind === 'range'
            ? section => edit.show(key, chart.options, undefined, section)
            : undefined,
        extras: () => openSettings(key),
        insertInNote:
          !readonly && view === 'sheet' && chart.kind === 'range' && placeInNote
            ? () => placeInNote(key)
            : undefined,
        move: card.move,
        remove: card.remove,
      };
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
          key.startsWith(placementKey(chartPrefix, view)) ||
          isSheetCheckboxKey(key) ||
          coordinates(key)
      )
    )
      refresh();
  };
  map.observe(update);
  const offProjection = onProjection(map, refresh);
  const subscription = viewport.viewportUpdated.subscribe(layout);
  refresh();
  return () => {
    subscription.unsubscribe();
    edit?.dispose();
    settings.close();
    settings.remove();
    offProjection();
    map.unobserve(update);
    layer.remove();
  };
}
