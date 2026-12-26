import { projections } from '@affine/core/components/spreadsheet/live-values';
import {
  calculateSheet,
  coordinates,
} from '@affine/core/components/spreadsheet/model';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { ConnectorElementModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { listCharts } from './charts';
import { revisionOf } from './revision';

export function auditDocument(store: Store) {
  const map = spreadsheetMap(store.spaceDoc);
  const current = projections(map);
  type Finding = {
    code: string;
    severity: 'error' | 'warning';
    message: string;
    action: string;
    chartId?: string;
    elementId?: string;
    cell?: string;
  };
  const findings: Finding[] = (current?.issues ?? []).map(message => ({
    code: 'BROKEN_LINK',
    severity: 'error',
    message,
    action: 'Inspect the linked range and permissions.',
  }));
  const calculate = calculateSheet(map);
  for (const [key, value] of map) {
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
  let offset: number | null = 0;
  while (offset !== null) {
    const page = listCharts(store, offset);
    for (const chart of page.results) {
      const { chartId, source } = chart;
      if (
        !source ||
        ('kind' in source &&
          source.kind === 'range' &&
          source.options.sourceDocId &&
          !current?.sources.has(source.options.sourceDocId))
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
  const surface = getSurfaceBlock(store);
  for (const el of surface?.elementModels ?? []) {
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
  return {
    revision: revisionOf(store.spaceDoc),
    issues: findings.slice(0, 200).map(f => f.message),
    findings: findings.slice(0, 200),
    total: findings.length,
  };
}
