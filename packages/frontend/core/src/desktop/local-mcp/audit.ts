import { chartSource } from '@affine/core/blocksuite/chart/table-source';
import {
  readSheetChart,
  validChartRanges,
} from '@affine/core/components/spreadsheet/chart-model';
import {
  canvasLabelBindings,
  chartReference,
  connectorStyleBindings,
  links,
  projections,
  shapeStyleBindings,
} from '@affine/core/components/spreadsheet/live-values';
import {
  calculateSheet,
  coordinates,
} from '@affine/core/components/spreadsheet/model';
import { region } from '@affine/core/components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  ConnectorElementModel,
  FrameBlockModel,
  GroupElementModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { listCharts } from './charts';
import { revisionOf } from './revision';

export type Finding = {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  action: string;
  chartId?: string;
  elementId?: string;
  cell?: string;
  blockId?: string;
  range?: string;
  rowId?: string;
  columnId?: string;
  evidence?: Record<string, unknown>;
};

export function inaccessibleSource(): Finding {
  return {
    code: 'SOURCE_INACCESSIBLE',
    severity: 'warning',
    message: 'Cannot verify the linked source.',
    action:
      'Check workspace access and synchronization before changing this link.',
  };
}

export function auditDocument(store: Store) {
  const map = store.spaceDoc.share.has(spreadsheetKey)
    ? spreadsheetMap(store.spaceDoc)
    : undefined;
  const current = map && projections(map);
  const findings: Finding[] = (current?.issues ?? []).map((message, index) =>
    current?.inaccessibleIssues?.has(index)
      ? inaccessibleSource()
      : {
          code: 'BROKEN_LINK',
          severity: 'error',
          message,
          action: 'Inspect the linked range and permissions.',
        }
  );
  const surface = getSurfaceBlock(store);
  if (map) {
    const bindings = canvasLabelBindings(map);
    const styles = connectorStyleBindings(map);
    const shapeStyles = shapeStyleBindings(map);
    for (const [key] of map) {
      if (
        key.startsWith('connector-style:') ||
        key.startsWith('shape-style:')
      ) {
        const kind = key.startsWith('shape-style:') ? 'shape' : 'connector';
        const binding = (kind === 'shape' ? shapeStyles : styles).get(key);
        if (!binding)
          findings.push({
            code: 'INVALID_STYLE_BINDING',
            severity: 'error',
            message: 'Malformed or excessive canvas style binding.',
            action: 'Review the canvas property binding.',
          });
        else if (surface?.getElementById(binding.elementId)?.type !== kind)
          findings.push({
            code: 'ORPHAN_STYLE_BINDING',
            severity: 'warning',
            elementId: binding.elementId,
            message: 'Bound canvas property has no matching element.',
            action: 'Review source authority before cleaning up.',
          });
        continue;
      }
      const kind = key.startsWith('shape-label:')
        ? 'shape'
        : key.startsWith('connector-label:')
          ? 'connector'
          : key.startsWith('group-label:')
            ? 'group'
            : key.startsWith('frame-label:')
              ? 'frame'
              : undefined;
      if (!kind) continue;
      const elementId = key.slice((kind + '-label:').length);
      const binding = bindings.get(elementId);
      if (!binding || binding.kind !== kind)
        findings.push({
          code: 'INVALID_LABEL_BINDING',
          severity: 'error',
          elementId,
          message: 'Malformed or excessive canvas label binding.',
          action: 'Review the label binding and source of truth.',
        });
      else if (
        kind === 'frame'
          ? !(store.getModelById(elementId) instanceof FrameBlockModel)
          : surface?.getElementById(elementId)?.type !== kind
      )
        findings.push({
          code: 'ORPHAN_LABEL_BINDING',
          severity: 'warning',
          elementId,
          message: 'Bound canvas label has no matching element.',
          action:
            'Restore the element or review its source authority before cleaning up.',
        });
    }
    const validLinks = new Set<string>();
    for (const link of links(map)) {
      validLinks.add('link:' + link.range);
      const a = region(link.range),
        b = link.sourceRange ? region(link.sourceRange) : undefined;
      if (
        !a ||
        !!link.sourceRange === !!link.databaseId ||
        (link.sourceRange &&
          (!b ||
            a.b.row - a.a.row !== b.b.row - b.a.row ||
            a.b.column - a.a.column !== b.b.column - b.a.column))
      )
        findings.push({
          code: 'INVALID_RANGE',
          severity: 'error',
          range: link.range,
          message: 'Invalid linked rectangle ' + link.range,
          action: 'Choose matching source and target dimensions.',
        });
    }
    const calculate = calculateSheet(map);
    for (const [key, value] of map) {
      if (key.startsWith('link:') && !validLinks.has(key))
        findings.push({
          code: 'INVALID_LINK',
          severity: 'error',
          range: key.slice(5),
          message: 'Malformed data link ' + key,
          action: 'Inspect the source and destination range.',
        });
      if (key.startsWith('sheet:chart:') && !map.has(key.slice(6)))
        findings.push({
          code: 'ORPHAN_CHART',
          severity: 'warning',
          chartId: key.slice(6),
          message: 'Chart placement without a definition.',
          action: 'Restore the chart definition or review its placement.',
        });
      if (
        key.startsWith('chart:') &&
        !chartReference(map, key) &&
        !readSheetChart(value)
      )
        findings.push({
          code: 'INVALID_CHART',
          severity: 'error',
          chartId: key,
          message: 'Unreadable chart definition.',
          action: 'Check the chart type, axes and series ranges.',
        });
      if (!coordinates(key) || !value.startsWith('=')) continue;
      const result = calculate(key);
      if (/^#(RÉF|REF|CYCLE|FORMULE|VALEUR|DIV\/0)!/.test(result))
        findings.push({
          code: 'FORMULA_ERROR',
          severity: 'error',
          cell: key,
          message: key + ' ' + result,
          action: 'Review the formula and its references.',
        });
    }
  }
  let offset: number | null = 0;
  while (offset !== null) {
    const page = listCharts(store, offset);
    for (const chart of page.results) {
      const { chartId, source } = chart;
      if (
        source &&
        'kind' in source &&
        source.kind === 'range' &&
        !validChartRanges(source.options)
      ) {
        findings.push({
          code: 'INVALID_RANGE',
          severity: 'error',
          chartId,
          message: 'Invalid chart axes or series lengths.',
          action: 'Check X and Y ranges, filters and series.',
        });
        continue;
      }
      const table = source && 'sourceId' in source ? source : undefined;
      const columns =
        table && chartSource(store, table.sourceId, table.header)?.columns;
      const external =
        source &&
        'kind' in source &&
        source.kind === 'range' &&
        source.options.sourceDocId;
      if (
        (external && !current?.sources.has(external)) ||
        (!source &&
          chart.definition &&
          !current?.sources.has(chart.definition.sourceDocId))
      ) {
        findings.push({ ...inaccessibleSource(), chartId });
        continue;
      }
      if (
        !source ||
        (table &&
          (!columns ||
            [table.category, table.measure, table.series].some(
              id => id && !columns.some(c => c.id === id)
            )))
      )
        findings.push({
          code: 'MISSING_CHART_SOURCE',
          severity: 'error',
          chartId,
          message:
            (source ? 'Missing source ' : 'Missing definition ') + chartId,
          action: 'Verify the definition and source page access.',
        });
      else if (!chart.points?.length)
        findings.push({
          code: 'EMPTY_CHART',
          severity: 'warning',
          chartId,
          message: 'Empty chart ' + chartId,
          action: 'Check the chart ranges and numeric values.',
        });
    }
    offset = page.nextOffset;
  }
  for (const el of surface?.elementModels ?? []) {
    if (el instanceof GroupElementModel) {
      for (const id of el.children.keys()) {
        if (!surface?.getElementById(id) && !store.getModelById(id))
          findings.push({
            code: 'ORPHAN_MEMBER',
            severity: 'warning',
            elementId: el.id,
            evidence: { member: id },
            message: 'Group member unavailable.',
            action: 'Check group membership and restore the missing object.',
          });
      }
    }
    if (!(el instanceof ConnectorElementModel)) continue;
    for (const end of [el.source, el.target]) {
      if (
        end.id &&
        !surface?.getElementById(end.id) &&
        !store.getModelById(end.id)
      )
        findings.push({
          code: 'MISSING_ENDPOINT',
          severity: 'error',
          elementId: el.id,
          message: 'Missing endpoint ' + el.id,
          action: 'Reconnect or remove the dangling connector.',
        });
    }
  }
  return { revision: revisionOf(store.spaceDoc), findings };
}
