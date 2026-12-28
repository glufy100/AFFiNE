import {
  chartBlockFlavour,
  type ChartBlockModel,
} from '@affine/core/blocksuite/chart/model';
import {
  type ChartOptions,
  chartsIn,
  validChartRanges,
} from '@affine/core/components/spreadsheet/chart-model';
import { links as sheetLinks } from '@affine/core/components/spreadsheet/live-values';
import {
  address,
  calculateSheet,
  coordinates,
  sheetColumns,
  sheetRows,
} from '@affine/core/components/spreadsheet/model';
import {
  merges,
  overlaps,
  region,
  sheetRules,
} from '@affine/core/components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';

import { type Call, McpError, pageOf } from './access';

export function pos(cell: string) {
  const result = coordinates(cell.toUpperCase());
  if (!result) throw new McpError('Invalid cell address.');
  return result;
}
export function rectangle(range: string, limit = 5000) {
  const [a, b = a] = range.split(':');
  const start = pos(a),
    end = pos(b);
  const columns = end.column - start.column + 1,
    rows = end.row - start.row + 1;
  if (rows < 1 || columns < 1 || rows * columns > limit)
    throw new McpError('Choose an ordered range of up to ' + limit + ' cells.');
  return { start, end, rows, columns };
}
// Every cell, format and checkbox moves together. Chart placements are pixels.
const atCell = /^((?:format:|checkbox:)?)([A-Z]{1,3}[1-9]\d*)(:.*)?$/;

export function shiftSheet(
  store: Store,
  call: Call<'insert_sheet_axis' | 'delete_sheet_axis'>
) {
  const { axis, at, count = 1 } = call.args;
  const anchor = pos(at)[axis];
  const remove = call.name === 'delete_sheet_axis';
  const limit = axis === 'row' ? sheetRows : sheetColumns;
  if (anchor + count > limit) throw new McpError('Outside the sheet.');
  function shift(cell: string) {
    const p = pos(cell);
    if (p[axis] < anchor) return cell;
    if (remove && p[axis] < anchor + count) return;
    p[axis] += remove ? -count : count;
    if (p[axis] >= limit)
      throw new McpError('This would overwrite the edge of the sheet.');
    return address(p.row, p.column);
  }
  function rewrite(raw: string) {
    // Never rewrite text constants or function names such as LOG10.
    return raw.replace(
      /"(?:[^"]|"")*"|\b[A-Z]{1,3}[1-9]\d{0,6}\b(?!\s*\()/gi,
      token => {
        if (token.startsWith('"') || !coordinates(token.toUpperCase()))
          return token;
        const updated = shift(token.toUpperCase());
        if (!updated)
          throw new McpError(
            'This would remove a reference in a formula or chart. Adjust it first.'
          );
        return updated;
      }
    );
  }
  function adjust(o: ChartOptions) {
    if (o.sourceDocId) return o;
    const result = {
      ...o,
      labels: rewrite(o.labels),
      values: rewrite(o.values),
      ...(o.series ? { series: rewrite(o.series) } : {}),
      ...(o.rangeSeries
        ? {
            rangeSeries: o.rangeSeries.map(s => ({
              ...s,
              y: rewrite(s.y),
              ...(s.x ? { x: rewrite(s.x) } : {}),
            })),
          }
        : {}),
    };
    if (!validChartRanges(result))
      throw new McpError('Change the chart ranges before this edit.');
    return result;
  }
  const map = spreadsheetMap(store.spaceDoc);
  const drop: string[] = [],
    put = new Map<string, string>();
  for (const [key, value] of map) {
    if (key.startsWith('authority:')) {
      const p = coordinates(key.slice(10));
      if (p && p[axis] >= anchor)
        throw new McpError(
          'Release source-of-truth cells before shifting this axis.'
        );
    }
    if (key.startsWith('size:' + axis + ':')) {
      const i = Number(key.split(':')[2]);
      if (i >= anchor) {
        drop.push(key);
        if (!remove || i >= anchor + count) {
          const next = i + (remove ? -count : count);
          if (next >= limit) throw new McpError('Size outside the sheet.');
          put.set('size:' + axis + ':' + next, value);
        }
      }
      continue;
    }
    if (/^(rule|merge|link):/.test(key)) {
      const range = region(
        key.startsWith('merge:') ? value : JSON.parse(value).range
      );
      if (range && range.b[axis] >= anchor)
        throw new McpError(
          'Remove affected merges, rules and links before shifting this axis.'
        );
    }
    const m = atCell.exec(key);
    if (!m || !coordinates(m[2])) continue;
    const cell = shift(m[2]);
    if (!cell) {
      drop.push(key);
      continue;
    }
    const next = m[1] + cell + (m[3] ?? '');
    const raw = !m[1] && value.startsWith('=') ? rewrite(value) : value;
    if (next !== key) drop.push(key);
    if (next !== key || raw !== value) put.set(next, raw);
  }
  for (const { key, chart } of chartsIn(map)) {
    if (chart.kind !== 'range') continue;
    const adjusted = adjust(chart.options);
    if (JSON.stringify(adjusted) !== JSON.stringify(chart.options)) {
      const raw = JSON.parse(map.get(key) ?? '{}');
      put.set(
        key,
        JSON.stringify({ ...raw, options: { ...raw.options, ...adjusted } })
      );
    }
  }
  const blocks = store.getModelsByFlavour([
    chartBlockFlavour,
  ]) as ChartBlockModel[];
  const links = blocks.flatMap(block => {
    const current = block.props.linkedChart;
    if (!current) return [];
    const updated = adjust(current);
    if (JSON.stringify(updated) === JSON.stringify(current)) return [];
    if (block.props.lockedBySelf) throw new McpError('Linked chart is locked.');
    return [{ block, updated }];
  });
  store.transact(() => {
    for (const key of drop) map.delete(key);
    for (const [k, v] of put) map.set(k, v);
    for (const { block, updated } of links)
      store.updateBlock(block, { linkedChart: updated });
  });
  return { axis, at, count, charts: links.length };
}

export function rowsTool(
  store: Store,
  call: Call<'sort_range' | 'filter_range'>
) {
  if (!store.spaceDoc.share.has(spreadsheetKey))
    throw new McpError('No spreadsheet.');
  const map = spreadsheetMap(store.spaceDoc);
  const { start, end, rows, columns } = rectangle(call.args.range);
  const by = pos(call.args.by).column;
  if (by < start.column || by > end.column)
    throw new McpError('Choose a column in the range.');
  const calculate = calculateSheet(map);
  const records = Array.from({ length: rows }, (_, i) => ({
    row: start.row + i,
    key: calculate(address(start.row + i, by)),
  }));
  if (call.name === 'filter_range') {
    const { value, operator, offset } = call.args;
    const target = String(value ?? '').toLowerCase();
    const matches = records.filter(({ key }) => {
      if (operator === 'empty') return !key;
      if (operator === 'contains') return key.toLowerCase().includes(target);
      if (operator === 'equals') return key.toLowerCase() === target;
      if (!key.trim()) return false;
      return operator === 'greater'
        ? Number(key) > Number(value)
        : Number(key) < Number(value);
    });
    const page = pageOf(
      matches,
      offset,
      Math.max(1, Math.floor(200 / columns))
    );
    return {
      ...page,
      total: matches.length,
      results: page.results.map(({ row }) => ({
        row: row + 1,
        values: Array.from({ length: columns }, (_, c) =>
          calculate(address(row, start.column + c)).slice(0, 512)
        ),
      })),
    };
  }
  const area = { a: start, b: end };
  if (
    [...map.keys()].some(key => {
      const p = key.startsWith('authority:') && coordinates(key.slice(10));
      return (
        p &&
        p.row >= start.row &&
        p.row <= end.row &&
        p.column >= start.column &&
        p.column <= end.column
      );
    })
  )
    throw new McpError('Release source-of-truth cells before sorting.');
  if (
    merges(map).some(r => overlaps(r, area)) ||
    sheetLinks(map).some(link => {
      const r = region(link.range);
      return r && overlaps(r, area);
    }) ||
    sheetRules(map).some(
      rule => rule.kind === 'validation' && overlaps(rule, area)
    )
  )
    throw new McpError('Cannot sort merged, linked or validated cells.');
  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  const sign = call.args.descending ? -1 : 1;
  records.sort((a, b) =>
    a.key && b.key
      ? sign *
        (Number.isFinite(+a.key) && Number.isFinite(+b.key)
          ? Number(a.key) - Number(b.key)
          : collator.compare(a.key, b.key))
      : Number(!a.key) - Number(!b.key)
  );
  const order = new Map(
    records.map((record, i) => [record.row, start.row + i])
  );
  const moves: { key: string; next: string; raw: string }[] = [];
  for (const [key, raw] of map) {
    const m = atCell.exec(key);
    if (!m) continue;
    const p = coordinates(m[2]);
    if (
      !p ||
      p.column < start.column ||
      p.column > end.column ||
      !order.has(p.row)
    )
      continue;
    if (!m[1] && raw.startsWith('='))
      throw new McpError(
        'Sort only a range of literal cells to keep formulas intact.'
      );
    moves.push({
      key,
      raw,
      next: m[1] + address(order.get(p.row) ?? p.row, p.column) + (m[3] ?? ''),
    });
  }
  store.transact(() => {
    for (const { key } of moves) map.delete(key);
    for (const { raw, next } of moves) map.set(next, raw);
  });
  return { rows };
}
