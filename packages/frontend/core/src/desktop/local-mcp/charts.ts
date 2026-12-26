import {
  chartBlockFlavour,
  type ChartBlockModel,
  type ChartBlockProps,
} from '@affine/core/blocksuite/chart/model';
import {
  chartSource,
  chartSources,
  tableChartSnapshot,
} from '@affine/core/blocksuite/chart/table-source';
import {
  deleteUnlinkedChart,
  placeChart,
} from '@affine/core/components/spreadsheet/canvas-charts';
import {
  chartPng,
  renderChart,
  svgFile,
} from '@affine/core/components/spreadsheet/chart-image';
import {
  type ChartOptions,
  chartPrefix,
  chartsIn,
  chartSnapshot,
  type SheetChart,
  supportsChartSeries,
  validChartRanges,
} from '@affine/core/components/spreadsheet/chart-model';
import { ownChartSnapshot } from '@affine/core/components/spreadsheet/chart-own-data';
import { calculateSheet } from '@affine/core/components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';
import { nanoid } from 'nanoid';

import {
  type Args,
  type Call,
  container,
  McpError,
  pageOf,
  requireBlock,
} from './access';
import { surfaceOf, xywh } from './canvas';
import { revisionOf } from './revision';

function optionsFor(
  store: Store,
  args: Args<'create_chart'> | Args<'update_chart'>
): Partial<ChartBlockProps> {
  const { type, title, style, source, aggregation = 'sum' } = args;
  const base = { type, title, ...(style ? { style } : {}) };
  if (source.kind === 'own')
    return {
      sourceMode: 'own',
      ownChart: {
        ...base,
        rows: source.rows.map(row => ({ x: row.x, y: String(row.y) })),
      },
    };
  if (source.kind === 'table') {
    const header = source.header ?? true;
    const fields = chartSource(store, source.blockId, header)?.columns;
    if (
      !fields ||
      ![source.category, source.measure].every(id =>
        fields.some(f => f.id === id)
      )
    )
      throw new McpError('Use valid column IDs from the same document.');
    return {
      sourceMode: 'table',
      tableChart: {
        ...base,
        header,
        aggregation,
        sourceId: source.blockId,
        category: source.category,
        measure: source.measure,
      },
    };
  }
  const { series, x } = source;
  if (series.length > 1 && type !== 'scatter' && !supportsChartSeries(type))
    throw new McpError('Choose a chart type with multiple series.');
  if (type !== 'scatter' && series.some(s => s.x))
    throw new McpError('Use shared X for this chart type.');
  const options: ChartOptions = {
    ...base,
    aggregation,
    ...(source.sourceDocId && source.sourceDocId !== store.id
      ? { sourceDocId: source.sourceDocId }
      : {}),
    labels: x?.toUpperCase() ?? '',
    values: series[0].y.toUpperCase(),
    rangeSeries: series.map(s => ({
      name: s.name,
      y: s.y.toUpperCase(),
      ...(s.x ? { x: s.x.toUpperCase() } : {}),
    })),
  };
  if (!validChartRanges(options))
    throw new McpError('Invalid X or Y range. Check lengths and alignment.');
  return { sourceMode: 'sheet', linkedChart: options };
}

export function listCharts(store: Store, offset?: number, select?: string) {
  const map = store.spaceDoc.share.has(spreadsheetKey)
    ? spreadsheetMap(store.spaceDoc)
    : undefined;
  const calculate = map ? calculateSheet(map) : () => '';
  const sheet = map ? chartsIn(map) : [];
  const blocks = store.getModelsByFlavour([
    chartBlockFlavour,
  ]) as ChartBlockModel[];
  const all = [...blocks, ...sheet];
  const entries = pageOf(
    select ? all.filter(e => ('key' in e ? e.key : e.id) === select) : all,
    offset,
    10
  );
  return {
    ...entries,
    revision: revisionOf(store.spaceDoc),
    results: entries.results.map(entry => {
      if ('key' in entry) {
        const snapshot = chartSnapshot(entry.chart, calculate);
        return {
          chartId: entry.key,
          placement: 'spreadsheet',
          source: entry.chart,
          points: snapshot.points,
          snapshot: select ? snapshot : undefined,
        };
      }
      const { sheetChart, sourceMode, linkedChart, tableChart, ownChart } =
        entry.props;
      const mode =
        sourceMode ??
        (tableChart ? 'table' : sheetChart || linkedChart ? 'sheet' : 'own');
      const linked: SheetChart | undefined = linkedChart
        ? { kind: 'range', options: linkedChart }
        : sheet.find(s => s.key === sheetChart)?.chart;
      const snapshot =
        mode === 'own' && ownChart
          ? ownChartSnapshot(ownChart)
          : mode === 'table' && tableChart
            ? tableChartSnapshot(store, tableChart)
            : mode === 'sheet' && linked
              ? chartSnapshot(linked, calculate)
              : undefined;
      return {
        chartId: entry.id,
        sharedChartId:
          mode === 'sheet' && !linkedChart ? sheetChart : undefined,
        placement:
          entry.parent?.flavour === 'affine:surface' ? 'canvas' : 'note',
        mode,
        source:
          mode === 'own' ? ownChart : mode === 'sheet' ? linked : tableChart,
        points: snapshot?.points,
        snapshot: select ? snapshot : undefined,
      };
    }),
  };
}

export async function exportChart(store: Store, args: Args<'export_chart'>) {
  const chart = listCharts(store, 0, args.chartId).results[0]?.snapshot;
  if (!chart) throw new McpError('Chart unavailable.');
  const svg = renderChart(chart);
  const blob = args.format === 'png' ? await chartPng(svg) : svgFile(svg);
  if (blob.size > 2097152) throw new McpError('Chart image exceeds 2 MiB.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16000));
  return { mime: blob.type, data: btoa(binary) };
}

export function chartTool(
  store: Store,
  call: Call<
    | 'reference_chart'
    | 'create_chart'
    | 'update_chart'
    | 'list_charts'
    | 'list_chart_sources'
    | 'delete_chart'
  >
) {
  if (call.name === 'list_charts') return listCharts(store, call.args.offset);
  if (call.name === 'list_chart_sources') {
    const page = pageOf(chartSources(store), call.args.offset, 10);
    return {
      ...page,
      results: page.results.map(({ id, label }) => ({
        blockId: id,
        label,
        columns: chartSource(store, id, call.args.header ?? true)?.columns,
      })),
    };
  }
  if (call.name === 'delete_chart') {
    const { chartId } = call.args;
    if (chartId.startsWith(chartPrefix)) {
      const blocks = store.getModelsByFlavour([
        chartBlockFlavour,
      ]) as ChartBlockModel[];
      if (blocks.some(model => model.props.sheetChart === chartId))
        throw new McpError(
          'This chart is still linked to a note or canvas block.'
        );
      if (
        !store.spaceDoc.share.has(spreadsheetKey) ||
        !deleteUnlinkedChart(spreadsheetMap(store.spaceDoc), chartId)
      )
        throw new McpError('Unknown chart or still placed on the canvas.');
    } else {
      const model = requireBlock(
        store,
        chartId,
        chartBlockFlavour
      ) as ChartBlockModel;
      if (model.props.lockedBySelf || model.children.length)
        throw new McpError('Chart is locked or contains nested content.');
      store.deleteBlock(model);
    }
    return { removed: chartId };
  }
  if (call.name === 'reference_chart') return referenceChart(store, call.args);
  const props = optionsFor(store, call.args);
  if (
    call.name === 'update_chart'
      ? call.args.chartId.startsWith(chartPrefix)
      : call.args.placement === 'spreadsheet'
  ) {
    if (!props.linkedChart)
      throw new McpError('Spreadsheet charts require a cell range.');
    const map = spreadsheetMap(store.spaceDoc);
    const chartId =
      call.name === 'update_chart' ? call.args.chartId : chartPrefix + nanoid();
    if (
      call.name === 'update_chart' &&
      !chartsIn(map).some(chart => chart.key === chartId)
    )
      throw new McpError('Unknown chart.');
    const chart: SheetChart = { kind: 'range', options: props.linkedChart };
    store.spaceDoc.transact(() => {
      map.set(chartId, JSON.stringify(chart));
      if (call.name === 'create_chart') {
        const { x, y, width, height } = call.args.bounds ?? {
          x: 320,
          y: 60,
          width: 440,
          height: 280,
        };
        placeChart(
          map,
          chartId,
          'sheet',
          [x + width / 2, y + height / 2],
          width,
          height
        );
      }
    });
    return { chartId };
  }
  if (call.name === 'update_chart') {
    const model = requireBlock(
      store,
      call.args.chartId,
      chartBlockFlavour
    ) as ChartBlockModel;
    if (model.props.lockedBySelf) throw new McpError('Locked chart.');
    const shared = model.props.sheetChart;
    if (props.linkedChart && shared && !model.props.linkedChart) {
      const map = spreadsheetMap(store.spaceDoc);
      if (!map.has(shared)) throw new McpError('Missing shared chart.');
      store.transact(() => {
        map.set(
          shared,
          JSON.stringify({ kind: 'range', options: props.linkedChart })
        );
        store.updateBlock(model, { sourceMode: 'sheet' });
      });
      return { chartId: model.id, sharedChartId: shared };
    }
    store.updateBlock(model, props);
    return { chartId: model.id };
  }
  if (call.args.placement === 'canvas') {
    if (!call.args.bounds) throw new McpError('Canvas charts require bounds.');
    return {
      chartId: store.addBlock(
        chartBlockFlavour,
        { ...props, xywh: xywh(call.args.bounds) },
        surfaceOf(store)
      ),
    };
  }
  return {
    chartId: store.addBlock(
      chartBlockFlavour,
      props,
      container(store, call.args.parentId)
    ),
  };
}

function referenceChart(store: Store, args: Args<'reference_chart'>) {
  const { placement, bounds = { x: 320, y: 60, width: 440, height: 280 } } =
    args;
  const map = spreadsheetMap(store.spaceDoc);
  const block = args.chartId.startsWith(chartPrefix)
    ? undefined
    : (requireBlock(store, args.chartId, chartBlockFlavour) as ChartBlockModel);
  const options = block?.props.linkedChart;
  if (
    block &&
    (block.props.lockedBySelf ||
      (block.props.sourceMode && block.props.sourceMode !== 'sheet'))
  )
    throw new McpError('Use an unlocked, range-linked chart.');
  const key = options
    ? chartPrefix + nanoid()
    : (block?.props.sheetChart ?? args.chartId);
  if (!options && !chartsIn(map).some(chart => chart.key === key))
    throw new McpError('Unknown spreadsheet chart.');
  const parent =
    placement === 'note'
      ? container(store, args.parentId)
      : placement === 'canvas'
        ? surfaceOf(store)
        : undefined;
  let chartId = key;
  store.transact(() => {
    if (block && options) {
      map.set(key, JSON.stringify({ kind: 'range', options }));
      store.updateBlock(block, {
        sheetChart: key,
        linkedChart: null,
        sourceMode: 'sheet',
      });
    }
    if (parent)
      chartId = store.addBlock(
        chartBlockFlavour,
        {
          sourceMode: 'sheet',
          sheetChart: key,
          ...(placement === 'canvas' ? { xywh: xywh(bounds) } : {}),
        },
        parent
      );
    else
      placeChart(
        map,
        key,
        'sheet',
        [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2],
        bounds.width,
        bounds.height
      );
  });
  return { chartId, sharedChartId: key, placement };
}
