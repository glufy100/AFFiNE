import { I18n } from '@affine/i18n';

import { setSheetCell, sheetCheckboxState } from './cell-checkbox';
import {
  type ChartOptions,
  chartPointLimit,
  chartRange,
  type SheetChart,
  validChartRanges,
} from './chart-model';
import type { ChartDataView } from './chart-view';
import {
  canonicalCellWritable,
  canWriteLiveCell,
  captureLiveCell,
  cellAuthority,
  linkedCell,
  links,
  liveCellAuthority,
  projections,
  setSourceExclusive,
  toggleLiveCellAuthority,
  writeLiveCell,
} from './live-values';
import {
  address,
  coordinates,
  sheetColumns,
  type SheetMap,
  sheetRows,
} from './model';
import { editSheet } from './sheet-history';
import { contains, region, writePolicy } from './sheet-layout';

function extend(source: string) {
  const range = chartRange(source);
  if (!range.length || range.length >= chartPointLimit) return source;
  const first = coordinates(range[0]);
  const last = coordinates(range[range.length - 1]);
  if (!first || !last) return source;
  const horizontal = first.row === last.row && first.column !== last.column;
  const row = last.row + (horizontal ? 0 : 1);
  const column = last.column + (horizontal ? 1 : 0);
  if (row >= sheetRows || column >= sheetColumns) return source;
  return `${range[0]}:${address(row, column)}`;
}

// A new row must extend the values and their matching labels together.
// Named series can point in different directions, so they require explicit edits.
function appendChartRow(options: ChartOptions): ChartOptions | undefined {
  if (options.rangeSeries?.length) return;
  const values = extend(options.values);
  if (values === options.values) return;
  const length = chartRange(options.values).length;
  const next = {
    ...options,
    values,
    labels: extend(options.labels),
    series: options.series && extend(options.series),
    data: options.data && {
      ...options.data,
      filters: options.data.filters?.map(filter =>
        chartRange(filter.field).length === length
          ? { ...filter, field: extend(filter.field) }
          : filter
      ),
    },
  };
  return validChartRanges(next) ? next : undefined;
}

export function sheetChartData(
  map: SheetMap,
  key: string | undefined,
  chart: SheetChart,
  readonly: boolean,
  canWrite = () => true,
  view?: string
): ChartDataView {
  if (chart.kind === 'snapshot')
    return {
      columns: [
        I18n['com.affine.spreadsheet.chart.category'](),
        I18n['com.affine.spreadsheet.chart.value'](),
        I18n['com.affine.spreadsheet.chart.series'](),
      ],
      rows: chart.snapshot.points.map((point, index) => ({
        id: String(index),
        name: String(index + 1),
        cells: [point.label, String(point.value), point.series ?? ''].map(
          value => ({ value })
        ),
      })),
    };
  const { labels, values, series, type, rangeSeries, sourceDocId } =
    chart.options;
  // A range on a different document must never fall back to similarly named
  // local cells when the source is missing or the reader lacks permission.
  const source = sourceDocId
    ? projections(map)?.sources.get(sourceDocId)
    : undefined;
  const readOnly = readonly || !!sourceDocId;
  const previous = key && map.get(key);
  const stillCurrent = () => canWrite() && (!key || map.get(key) === previous);
  const fields: [string, string[]][] = [
    [
      type === 'scatter' ? 'X' : I18n['com.affine.spreadsheet.chart.label'](),
      chartRange(labels),
    ],
  ];
  if (rangeSeries?.length) {
    rangeSeries.forEach(({ name, x, y }, index) => {
      const label =
        name ||
        I18n['com.affine.spreadsheet.chart.numbered-series']({
          index: String(index + 1),
        });
      if (type === 'scatter' && x) fields.push([`X · ${label}`, chartRange(x)]);
      fields.push([`Y · ${label}`, chartRange(y)]);
    });
  } else {
    fields.push(
      [
        type === 'scatter' ? 'Y' : I18n['com.affine.spreadsheet.chart.value'](),
        chartRange(values),
      ],
      [I18n['com.affine.spreadsheet.chart.series'](), chartRange(series ?? '')]
    );
  }
  const active = fields.filter(([, range]) => range.length);
  const primary = rangeSeries?.length
    ? rangeSeries
        .map(({ y }) => chartRange(y))
        .reduce(
          (longest, range) => (range.length > longest.length ? range : longest),
          []
        )
    : chartRange(values);
  const rows = primary.map((cell, index) => ({
    id: cell,
    name: cell,
    cells: active.map(([, range]) => {
      const address = range[index];
      if (!address) return { value: '' };
      const position = coordinates(address);
      const reserved =
        !!position &&
        links(map).some(link => {
          const area = region(link.range);
          return area && contains(area, position);
        });
      const projected = sourceDocId
        ? (source?.(address) ?? '#REF!')
        : linkedCell(map, address);
      if (projected !== undefined || reserved) {
        const draft =
          view && !sourceDocId
            ? captureLiveCell(map, address, view)
            : undefined;
        const current = () => stillCurrent() && (!draft || draft());
        const authority =
          !readonly && view
            ? liveCellAuthority(map, address, view, sourceDocId)
            : undefined;
        return {
          value: projected ?? '#REF!',
          draft,
          write:
            !readonly && canWriteLiveCell(map, address, sourceDocId, view)
              ? (value: string) =>
                  current()
                    ? writeLiveCell(
                        map,
                        address,
                        value,
                        projected ?? '#REF!',
                        sourceDocId,
                        current,
                        view
                      )
                    : false
              : undefined,
          authority:
            authority?.editable && view
              ? {
                  selected: authority.selected,
                  toggle: () =>
                    current()
                      ? toggleLiveCellAuthority(
                          map,
                          address,
                          view,
                          sourceDocId,
                          current
                        )
                      : false,
                }
              : undefined,
        };
      }
      const checked = sheetCheckboxState(map, address);
      const writer = view ?? 'anonymous-view';
      const formula = (map.get(address) ?? '').trimStart().startsWith('=');
      const selected = cellAuthority(map, address) === writer;
      const expectedAuthority = cellAuthority(map, address);
      return {
        type: checked === undefined ? undefined : ('checkbox' as const),
        value:
          checked !== undefined && !readonly
            ? String(checked)
            : (map.get(address) ?? ''),
        write:
          readonly || !canonicalCellWritable(map, address, writer) || formula
            ? undefined
            : (value: string) => {
                if (
                  !stillCurrent() ||
                  value.trimStart().startsWith('=') ||
                  (map.get(address) ?? '').trimStart().startsWith('=')
                )
                  return false;
                if (!writePolicy(map, writer)(address, value)) return false;
                editSheet(map, () => setSheetCell(map, address, value, writer));
                return true;
              },
        authority:
          !readonly && view && !formula
            ? {
                selected,
                toggle: () => {
                  if (
                    !stillCurrent() ||
                    cellAuthority(map, address) !== expectedAuthority
                  )
                    return false;
                  editSheet(map, () =>
                    setSourceExclusive(map, address, !selected, writer)
                  );
                  return true;
                },
              }
            : undefined,
      };
    }),
  }));
  // Adding a row in Chart Data extends sheet ranges; it must not appear
  // to create a canonical native database row inside a pinned relation.
  const pinnedRanges = links(map)
    .filter(link => Object.hasOwn(link, 'rowIds'))
    .map(link => region(link.range));
  const hasPinnedData = active.some(([, addresses]) =>
    addresses.some(address => {
      const p = coordinates(address);
      return !!p && pinnedRanges.some(area => !!area && contains(area, p));
    })
  );
  const next =
    !readOnly && !hasPinnedData && previous && appendChartRow(chart.options);
  return {
    columns: active.map(([name]) => name),
    rows,
    add:
      key && next
        ? () => {
            // A chart can be edited in another view while this tab is open.
            if (!canWrite() || map.get(key) !== previous) return;
            editSheet(map, () =>
              map.set(
                key,
                JSON.stringify({
                  kind: 'range',
                  options: next,
                } satisfies SheetChart)
              )
            );
          }
        : undefined,
  };
}
