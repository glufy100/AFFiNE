import { readDashboardSheet } from '@affine/core/blocksuite/chart/dashboard-sheet';
import {
  colors,
  type DashboardData,
  dashboardRows,
  dashboardTileIncomplete,
  defaultTiles,
  pointsFor,
} from '@affine/core/blocksuite/linked-data/dashboard-data';
import {
  databaseData,
  tableData,
} from '@affine/core/blocksuite/linked-data/dashboard-source';
import { accepts } from '@affine/core/blocksuite/linked-data/data';
import { label } from '@affine/core/blocksuite/linked-data/labels';
import type { LinkedDataModel } from '@affine/core/blocksuite/linked-data/model';
import { renderChart } from '@affine/core/components/spreadsheet/chart-image';
import { hasSpreadsheetCells } from '@affine/core/components/spreadsheet/model';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { I18n } from '@affine/i18n';
import type {
  DatabaseBlockModel,
  TableBlockModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { append, ink } from './canvas-svg';
import type { CanvasWarning } from './canvas-vector';
import type { Box } from './layout';

const border = '#d7e0eb';
const muted = '#50637b';

// Use the same display strings, filter, ordering and aggregations as the live
// view. Only matching rows enter the SVG, including its non-visible metadata.
export function drawLinkedView(
  parent: SVGElement,
  view: LinkedDataModel,
  store: Store | undefined,
  box: Box,
  warnings: CanvasWarning[],
  measure: CanvasRenderingContext2D | null
) {
  const { source, layout, order, filter, tiles } = view.props;
  const block = source && store?.getModelById(source.blockId);
  const { width, height } = box;
  const svg = append(parent, 'svg', {
    ...box,
    overflow: 'hidden',
    'data-view': layout,
  });
  let y = 0;
  let truncated = false;
  function rect(
    x: number,
    top: number,
    w: number,
    h: number,
    fill: string,
    radius = 0,
    stroke = 'none'
  ) {
    append(svg, 'rect', {
      x,
      y: top,
      width: Math.max(0, w),
      height: h,
      fill,
      rx: radius,
      stroke,
    });
  }
  function text(
    value: string,
    x: number,
    top: number,
    w: number,
    size = 13,
    weight = 400,
    fill = ink
  ) {
    if (!value || w <= 0) return;
    if (measure)
      measure.font = weight + ' ' + size + 'px system-ui, sans-serif';
    const fits = (s: string) =>
      (measure?.measureText(s).width ?? s.length * size * 0.6) <= w;
    const line = value.slice(0, 2000).replace(/\s+/g, ' ').trim();
    let shown = line;
    if (!fits(line)) {
      const chars = Array.from(line);
      let lo = 0,
        hi = chars.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (fits(chars.slice(0, mid).join('') + '…')) lo = mid;
        else hi = mid - 1;
      }
      shown = chars.slice(0, lo).join('') + '…';
    }
    const el = append(
      svg,
      'text',
      { x, y: top, fill, 'font-size': size, 'font-weight': weight },
      shown
    );
    if (shown !== line) append(el, 'title', {}, line.slice(0, 500));
  }
  function message(value: string) {
    rect(0, y, width, 34, '#f5f7fa', 5);
    text(value, 10, y + 22, width - 20, 12, 400, muted);
    y += 38;
  }
  function finish() {
    if (truncated || y > height)
      warnings.push({ elementId: view.id, code: 'LINKED_VIEW_TRUNCATED' });
    const used = Math.min(height, y);
    svg.setAttribute('height', String(used));
    return used;
  }
  if (view.props.kind === 'sync') {
    if (!block || !accepts(block, 'sync')) {
      warnings.push({ elementId: view.id, code: 'LINKED_SOURCE_UNAVAILABLE' });
      message(label('missing'));
      return finish();
    }
    text(label('synced'), 1, 21, width - 2, 15, 650);
    y = 33;
    if (block.flavour === 'affine:table') {
      const table = block as TableBlockModel;
      const byOrder = (a: { order: string }, b: { order: string }) =>
        a.order.localeCompare(b.order);
      const columns = Object.values(table.props.columns).sort(byOrder);
      const rows = Object.values(table.props.rows).sort(byOrder);
      if (columns.length && columns.length <= 100) {
        const w = width / columns.length;
        const maxRows = Math.min(100, Math.floor(1000 / columns.length));
        for (const [i, row] of rows.slice(0, maxRows).entries()) {
          if (y + 28 > height) {
            truncated = true;
            break;
          }
          rect(0, y, width, 28, i % 2 ? '#f5f7fa' : '#ffffff', 0, border);
          columns.forEach((column, j) => {
            const value =
              table.props.cells[
                row.rowId + ':' + column.columnId
              ]?.text.toString() ?? '';
            text(value, j * w + 5, y + 19, w - 10);
          });
          y += 28;
        }
        truncated ||= rows.length > maxRows;
      } else if (columns.length) truncated = true;
    } else {
      const props = block.props as Record<string, unknown>;
      const prefix = props.type === 'todo' ? (props.checked ? '☑ ' : '☐ ') : '';
      const content = prefix + (block.text?.toString() ?? '');
      for (const line of content.slice(0, 12000).split('\n').slice(0, 100)) {
        if (y + 22 > height) {
          truncated = true;
          break;
        }
        // Wrap by measured text width instead of silently omitting long lines.
        const chars = Array.from(line);
        let chunk = '';
        if (measure) measure.font = '400 13px system-ui, sans-serif';
        for (const char of chars) {
          const candidate = chunk + char;
          if (
            chunk &&
            (measure?.measureText(candidate).width ?? candidate.length * 8) >
              width - 12
          ) {
            if (y + 22 > height) {
              truncated = true;
              break;
            }
            text(chunk, 6, y + 16, width - 12);
            y += 22;
            chunk = char;
          } else chunk = candidate;
        }
        if (truncated || y + 22 > height) {
          truncated = true;
          break;
        }
        text(chunk, 6, y + 16, width - 12);
        y += 22;
      }
      truncated ||= content.length > 12000 || content.split('\n').length > 100;
    }
    return finish();
  }
  const sheetDashboard =
    layout === 'dashboard' &&
    !!source?.sheet &&
    store &&
    hasSpreadsheetCells(store)
      ? store
      : undefined;
  const tableDashboard =
    layout === 'dashboard' && block?.flavour === 'affine:table';
  if (
    !sheetDashboard &&
    !tableDashboard &&
    (!block || block.flavour !== 'affine:database')
  ) {
    warnings.push({ elementId: view.id, code: 'LINKED_SOURCE_UNAVAILABLE' });
    message(label('missing'));
    return finish();
  }
  const db =
    block?.flavour === 'affine:database'
      ? (block as DatabaseBlockModel)
      : undefined;
  // Bound the source work separately from the number of cells we paint.
  if (
    (db &&
      (db.children.length * Math.max(db.props.columns.length, 1) > 100000 ||
        db.props.columns.length > 100)) ||
    (sheetDashboard && spreadsheetMap(sheetDashboard.spaceDoc).size > 100000) ||
    (tableDashboard &&
      Object.keys((block as TableBlockModel).props.rows).length *
        Object.keys((block as TableBlockModel).props.columns).length >
        100000)
  ) {
    warnings.push({ elementId: view.id, code: 'LINKED_SOURCE_LIMIT' });
    message(
      db
        ? label('linked') +
            ' · ' +
            db.children.length +
            ' × ' +
            db.props.columns.length
        : label('linked') + ' · ' + label('missing')
    );
    return finish();
  }
  const data = sheetDashboard
    ? readDashboardSheet(sheetDashboard, sheetDashboard.id === view.store.id)
    : tableDashboard
      ? tableData(block as TableBlockModel)
      : db
        ? databaseData(db)
        : undefined;
  if (!data) {
    warnings.push({ elementId: view.id, code: 'LINKED_SOURCE_UNAVAILABLE' });
    message(label('missing'));
    return finish();
  }
  const rows = dashboardRows(data, filter, order);
  const fields = data.fields;
  const types = new Map(db?.props.columns.map(c => [c.id, c.type]) ?? []);
  const subtitle = label(layout) + '  ·  ' + rows.length;
  text(
    db?.props.title.toString() ||
      label(
        sheetDashboard
          ? 'sheetSource'
          : tableDashboard
            ? 'sourceTable'
            : 'empty'
      ),
    1,
    21,
    width < 240 ? width - 2 : width - 130,
    15,
    650
  );
  const compact = width < 240;
  text(
    subtitle,
    compact ? 1 : width - 118,
    compact ? 40 : 21,
    compact ? width - 2 : 116,
    12,
    500,
    muted
  );
  y = compact ? 51 : 33;

  function cell(
    field: DashboardData['fields'][number],
    row: DashboardData['rows'][number],
    x: number,
    top: number,
    w: number
  ) {
    const value = row.get(field.id) ?? '';
    const type = types.get(field.id);
    if (type === 'checkbox') {
      const yes = value === label('yes');
      rect(
        x,
        top + 7,
        14,
        14,
        yes ? '#236bd3' : '#ffffff',
        3,
        yes ? '#236bd3' : '#94a3b8'
      );
      if (yes)
        append(svg, 'path', {
          d: 'M' + (x + 3) + ' ' + (top + 14) + ' l3 3 5 -6',
          fill: 'none',
          stroke: '#fff',
          'stroke-width': 1.8,
        });
    } else if (value && (type === 'select' || type === 'multi-select')) {
      rect(x, top + 4, Math.min(w, value.length * 7 + 18), 21, '#e5f1ff', 6);
      text(value, x + 6, top + 19, w - 12, 12, 500, '#195896');
    } else {
      text(value || '—', x, top + 19, w, 13, field.id === 'title' ? 600 : 400);
    }
  }

  if (layout === 'dashboard') {
    const names = new Map(fields.map(f => [f.id, f.name]));
    const widgets = tiles ?? defaultTiles(data);
    truncated = widgets.length > 12;
    for (const tile of widgets.slice(0, 12)) {
      if (y >= height) {
        truncated = true;
        break;
      }
      const field = tile.operation === 'count' ? '' : names.get(tile.field);
      const group = tile.display === 'metric' ? '' : names.get(tile.group);
      const title =
        tile.title ||
        [label(tile.operation), field, group].filter(Boolean).join(' · ');
      const points = pointsFor(tile, rows);
      if (dashboardTileIncomplete(tile, data, rows, filter)) {
        warnings.push({
          elementId: view.id,
          code: 'PINNED_REFERENCE_UNAVAILABLE',
        });
        message(
          title + ' · ' + I18n['com.affine.spreadsheet.pinned-incomplete']()
        );
      } else if (field === undefined || group === undefined || !points.length) {
        message(
          title +
            ' · ' +
            label(
              field === undefined || group === undefined
                ? 'missingField'
                : 'noValues'
            )
        );
      } else if (tile.display === 'metric') {
        rect(1, y + 1, width - 2, 70, '#f8fafd', 7, border);
        text(title, 14, y + 23, width - 28, 13, 500, muted);
        text(
          points[0].value.toLocaleString(undefined, {
            maximumFractionDigits: 4,
          }),
          14,
          y + 55,
          width - 28,
          24,
          650,
          colors[tile.color] ?? colors.blue
        );
        y += 80;
      } else if (
        tile.display === 'ring' &&
        (points.some(p => p.value < 0) || !points.some(p => p.value > 0))
      ) {
        message(title + ' · ' + label('positiveOnly'));
      } else {
        const series = points.slice(0, 50);
        if (points.length > series.length) {
          truncated = true;
          if (tile.display === 'ring')
            series.push({
              name: '…',
              value: points.slice(50).reduce((n, p) => n + p.value, 0),
            });
        }
        const chart = renderChart({
          title,
          type:
            tile.display === 'ring'
              ? 'donut'
              : tile.display === 'line'
                ? 'line'
                : 'bar',
          points: series.map(p => ({
            label: p.name || label('emptyValue'),
            value: p.value,
          })),
          style: {
            palette:
              tile.display === 'ring'
                ? 'colorful'
                : tile.color === 'teal'
                  ? 'green'
                  : tile.color,
          },
        });
        const h = Math.min((width * 340) / 640, 330);
        chart.setAttribute('y', String(y));
        chart.setAttribute('width', String(width));
        chart.setAttribute('height', String(h));
        svg.append(chart);
        y += h + 6;
      }
    }
    if (!widgets.length) message(label('noValues'));
    return finish();
  }

  const visible = rows.slice(
    0,
    Math.min(100, Math.floor(1000 / fields.length))
  );
  truncated = visible.length < rows.length;
  if (!rows.length) message(label('noRows'));
  // Narrow tables switch to labelled records rather than dropping properties
  // or squeezing all values into unreadably small columns.
  else if (layout === 'table' && width / fields.length >= 80) {
    const w = width / fields.length;
    rect(0, y, width, 30, '#ecf1f8', 4);
    fields.forEach((f, i) =>
      text(f.name, i * w + 8, y + 20, w - 16, 12, 600, muted)
    );
    y += 30;
    for (const [index, row] of visible.entries()) {
      if (y >= height) {
        truncated = true;
        break;
      }
      rect(0, y, width, 30, index % 2 ? '#f7f9fc' : '#ffffff');
      fields.forEach((f, i) => cell(f, row, i * w + 8, y, w - 16));
      y += 30;
    }
    rect(0, y, width, 1, border);
    y += 3;
  } else {
    const columns =
      layout === 'gallery'
        ? Math.max(1, Math.min(4, Math.floor(width / 208)))
        : 1;
    const w = (width + 10) / columns - 10;
    const h = 38 + 28 * (fields.length - 1);
    const split = Math.min(128, w * 0.43);
    for (const [index, row] of visible.entries()) {
      if (y >= height) {
        truncated = true;
        break;
      }
      const x = (index % columns) * (w + 10);
      rect(x + 1, y + 1, w - 2, h, '#ffffff', 7, border);
      text(row.get('title') || label('empty'), x + 11, y + 23, w - 22, 14, 600);
      fields.slice(1).forEach((field, i) => {
        const top = y + 32 + 28 * i;
        text(field.name, x + 11, top + 19, split - 16, 12, 500, muted);
        cell(field, row, x + split, top, w - split - 10);
      });
      if (index % columns === columns - 1 || index === visible.length - 1)
        y += h + 10;
    }
  }
  if (visible.length < rows.length)
    message(visible.length + ' / ' + rows.length + ' …');
  return finish();
}
