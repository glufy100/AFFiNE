import { I18n } from '@affine/i18n';

import type { CanvasViewport } from './canvas-layout';
import {
  address,
  columnName,
  sheetColumns,
  type SheetMap,
  sheetRows,
} from './model';
import { editSheet } from './sheet-history';
import {
  cellAt,
  contains,
  gridSize,
  merges,
  type Region,
  sizeKey,
} from './sheet-layout';

const columnWidth = 112;
const rowHeader = 67;
const scrollHeight = 8_000_000;
const scrollWidth = rowHeader + sheetColumns * columnWidth;

// The sheet can exceed the browser's maximum scroll height. Map the first
// and last visible positions to the ends of a bounded pixel track.
function axis(total: number, count: number, length: number, visible: number) {
  const maxStart = total - count;
  const limit = Math.max(1, length - visible);
  return {
    start: (offset: number) =>
      Math.max(0, Math.min(maxStart, Math.round((offset * maxStart) / limit))),
    offset: (position: number) =>
      (Math.max(0, Math.min(maxStart, position)) * limit) / maxStart,
  };
}

export function createGridWindow(
  onWindowChange: () => void,
  map: SheetMap,
  readonly: boolean
) {
  let hidden = new Set<number>(),
    regions: Region[] = merges(map);
  const widthAt = (column: number) =>
    gridSize(map, 'column', column, columnWidth);
  const heightAt = (row: number) => gridSize(map, 'row', row, rowHeight());
  function resizeHandle(
    heading: HTMLTableCellElement,
    axis: 'row' | 'column',
    index: number
  ) {
    if (readonly) return;
    const horizontal = axis === 'column';
    const min = horizontal ? 48 : 24,
      max = horizontal ? 1200 : 480;
    const handle = document.createElement('span');
    handle.className = 'spreadsheet-resize-' + axis;
    handle.setAttribute('role', 'separator');
    handle.setAttribute(
      'aria-orientation',
      horizontal ? 'vertical' : 'horizontal'
    );
    const label = horizontal
      ? I18n['com.affine.spreadsheet.resize-column']()
      : I18n['com.affine.spreadsheet.resize-row']();
    handle.title = label;
    handle.setAttribute('aria-label', label + ' ' + heading.textContent);
    handle.tabIndex = -1;
    const key = sizeKey(axis, index);
    handle.ondblclick = e => {
      e.preventDefault();
      e.stopPropagation();
      editSheet(map, () => map.delete(key));
    };
    handle.onpointerdown = e => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      viewport.focus({ preventScroll: true });
      const start = horizontal ? e.clientX : e.clientY;
      const initial = horizontal ? widthAt(index) : heightAt(index);
      const rect = heading.getBoundingClientRect();
      const scale = (horizontal ? rect.width : rect.height) / initial || 1;
      handle.setPointerCapture(e.pointerId);
      let size = initial;
      handle.onpointermove = event => {
        size = Math.round(
          Math.min(
            max,
            Math.max(
              min,
              initial +
                ((horizontal ? event.clientX : event.clientY) - start) / scale
            )
          )
        );
        handle.style.transform =
          (horizontal ? 'translateX(' : 'translateY(') +
          (size - initial) +
          'px)';
        handle.dataset.size = size + ' px';
      };
      const end = () => {
        handle.style.transform = '';
        delete handle.dataset.size;
        handle.onpointermove =
          handle.onpointerup =
          handle.onpointercancel =
            null;
      };
      handle.onpointerup = () => {
        end();
        if (size !== initial) editSheet(map, () => map.set(key, String(size)));
      };
      handle.onpointercancel = end;
    };
    heading.append(handle);
  }
  const viewport = document.createElement('div');
  viewport.className = 'spreadsheet-viewport';
  viewport.tabIndex = 0;
  viewport.setAttribute(
    'aria-label',
    I18n['com.affine.spreadsheet.viewport']()
  );
  const area = document.createElement('div');
  area.className = 'spreadsheet-grid-area';
  area.style.width = `${scrollWidth}px`;
  area.style.height = `${scrollHeight}px`;
  const grid = document.createElement('table');
  grid.className = 'spreadsheet-grid';
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', I18n['com.affine.spreadsheet.grid']());
  grid.setAttribute('aria-rowcount', String(sheetRows + 1));
  grid.setAttribute('aria-colcount', String(sheetColumns + 1));
  area.append(grid);
  viewport.append(area);
  const header = grid.createTHead();
  const body = grid.createTBody();
  const cells = new Map<string, HTMLTableCellElement>();
  const layoutListeners = new Set<() => void>();
  let signature = '';
  let firstRow = 0;
  let firstColumn = 0;
  const rowHeight = () =>
    window.matchMedia('(pointer: coarse)').matches ? 36 : 28;
  const chartViewport: CanvasViewport = {
    get left() {
      return viewport.getBoundingClientRect().left;
    },
    get top() {
      return viewport.getBoundingClientRect().top;
    },
    zoom: 1,
    toModelCoordFromClientCoord([x, y]) {
      const { left, top } = viewport.getBoundingClientRect();
      return [
        x - left + firstColumn * columnWidth,
        y - top + firstRow * rowHeight(),
      ];
    },
    toViewCoord(x, y) {
      return [x - firstColumn * columnWidth, y - firstRow * rowHeight()];
    },
    viewportUpdated: {
      subscribe(callback) {
        layoutListeners.add(callback);
        return { unsubscribe: () => layoutListeners.delete(callback) };
      },
    },
  };

  function dimensions() {
    const heightPerRow = rowHeight();
    // A scroll track can temporarily contribute its full size to an
    // unconstrained editor panel. The page can never display that many cells.
    const height = Math.min(
      viewport.clientHeight || 560,
      window.innerHeight || 560
    );
    const width = Math.min(
      viewport.clientWidth || 900,
      window.innerWidth || 900
    );
    // A clipped cell must scroll fully into view on keyboard navigation.
    // render() keeps one extra row and column for the partial edges.
    let visibleRows = 0,
      visibleColumns = 0;
    let remaining = height - heightPerRow;
    for (let i = firstRow; i < sheetRows && remaining > 0; i++) {
      if (!hidden.has(i)) remaining -= heightAt(i);
      if (remaining >= 0) visibleRows++;
    }
    remaining = width - rowHeader;
    for (let i = firstColumn; i < sheetColumns && remaining > 0; i++) {
      remaining -= widthAt(i);
      if (remaining >= 0) visibleColumns++;
    }
    visibleRows = Math.max(1, visibleRows);
    visibleColumns = Math.max(1, visibleColumns);
    return {
      visibleRows,
      visibleColumns,
      vertical: axis(sheetRows, visibleRows, scrollHeight, height),
      horizontal: axis(sheetColumns, visibleColumns, scrollWidth, width),
    };
  }

  function render(beforeReplace: () => void) {
    const { vertical, horizontal } = dimensions();
    firstRow = vertical.start(viewport.scrollTop);
    firstColumn = horizontal.start(viewport.scrollLeft);
    for (const listener of layoutListeners) listener();
    // Recalculate visible edges at the new scroll position. A filtered row
    // consumes no pixels and a partially visible merged cell keeps its anchor.
    const windowSize = dimensions();
    const lastRow = Math.min(sheetRows, firstRow + windowSize.visibleRows + 1);
    const lastColumn = Math.min(
      sheetColumns,
      firstColumn + windowSize.visibleColumns + 1
    );
    const next = `${firstRow}:${firstColumn}:${lastRow}:${lastColumn}`;
    if (signature === next) return false;
    beforeReplace();
    signature = next;
    header.replaceChildren();
    body.replaceChildren();
    cells.clear();
    const top = header.insertRow();
    top.setAttribute('aria-rowindex', '1');
    const corner = document.createElement('th');
    corner.className = 'spreadsheet-corner';
    top.append(corner);
    for (let column = firstColumn; column < lastColumn; column++) {
      const entry = document.createElement('th');
      entry.scope = 'col';
      entry.setAttribute('aria-colindex', String(column + 2));
      entry.textContent = columnName(column);
      const w = widthAt(column) + 'px';
      entry.style.width = entry.style.minWidth = entry.style.maxWidth = w;
      resizeHandle(entry, 'column', column);
      top.append(entry);
    }
    const rows: number[] = [];
    for (let i = firstRow; i < lastRow; i++) if (!hidden.has(i)) rows.push(i);
    const visible = regions.filter(
      r =>
        r.a.row < lastRow &&
        r.b.row >= firstRow &&
        r.a.column < lastColumn &&
        r.b.column >= firstColumn
    );
    for (const row of rows) {
      const line = body.insertRow();
      line.setAttribute('aria-rowindex', String(row + 2));
      const heading = document.createElement('th');
      heading.className = 'spreadsheet-row-heading';
      heading.scope = 'row';
      heading.textContent = String(row + 1);
      resizeHandle(heading, 'row', row);
      const h = heightAt(row) + 'px';
      heading.style.height = h;
      line.append(heading);
      for (let column = firstColumn; column < lastColumn; column++) {
        const region = visible.find(r => contains(r, { row, column }));
        const startColumn = region
          ? Math.max(firstColumn, region.a.column)
          : column;
        if (
          region &&
          (column !== startColumn || row !== rows.find(i => i >= region.a.row))
        )
          continue;
        const cell = line.insertCell();
        const id = region ? cellAt(region.a) : address(row, column);
        if (region) {
          cell.colSpan = Math.min(region.b.column + 1, lastColumn) - column;
          cell.rowSpan = rows.filter(i => i >= row && i <= region.b.row).length;
          cell.dataset.merged = 'true';
        }
        let width = 0;
        for (let i = column; i < column + cell.colSpan; i++)
          width += widthAt(i);
        cell.style.width =
          cell.style.minWidth =
          cell.style.maxWidth =
            width + 'px';
        cell.style.height = h;
        cell.dataset.address = id;
        cell.setAttribute('aria-label', id);
        cell.setAttribute('aria-colindex', String(column + 2));
        cell.tabIndex = -1;
        cells.set(id, cell);
      }
    }
    return true;
  }

  function reveal(row: number, column: number, align = false) {
    const { visibleRows, visibleColumns, vertical, horizontal } = dimensions();
    const top = vertical.start(viewport.scrollTop);
    const left = horizontal.start(viewport.scrollLeft);
    if (align || row < top) viewport.scrollTop = vertical.offset(row);
    else if (row >= top + visibleRows) {
      viewport.scrollTop = vertical.offset(row - visibleRows + 1);
    }
    if (align || column < left) viewport.scrollLeft = horizontal.offset(column);
    else if (column >= left + visibleColumns) {
      viewport.scrollLeft = horizontal.offset(column - visibleColumns + 1);
    }
  }

  let pending = 0;
  function schedule() {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      onWindowChange();
    });
  }
  viewport.addEventListener('scroll', schedule, { passive: true });
  const observer = new ResizeObserver(schedule);
  observer.observe(viewport);

  return {
    viewport,
    grid,
    cells,
    chartViewport,
    render,
    reveal,
    invalidate(hiddenRows: Set<number>) {
      hidden = hiddenRows;
      regions = merges(map);
      signature = '';
    },
    canTab(column: number, step: number) {
      const end = Math.min(
        sheetColumns,
        firstColumn + dimensions().visibleColumns
      );
      return column + step >= firstColumn && column + step < end;
    },
    dispose: () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', schedule);
      cancelAnimationFrame(pending);
    },
  };
}
