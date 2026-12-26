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
  const issues = [...(current?.issues ?? [])];
  const calculate = calculateSheet(map);
  for (const [key, value] of map) {
    if (!coordinates(key) || !value.startsWith('=')) continue;
    const result = calculate(key);
    if (/^#(RÉF|REF|CYCLE|FORMULE|VALEUR|DIV\/0)!/.test(result))
      issues.push(key + ' ' + result);
  }
  let offset: number | null = 0;
  while (offset !== null) {
    const page = listCharts(store, offset);
    for (const chart of page.results) {
      if (!chart.source) issues.push('Missing definition ' + chart.chartId);
      else if (
        'kind' in chart.source &&
        chart.source.kind === 'range' &&
        chart.source.options.sourceDocId &&
        !current?.sources.has(chart.source.options.sourceDocId)
      )
        issues.push('Missing source ' + chart.chartId);
      else if (!chart.points?.length)
        issues.push('Empty chart ' + chart.chartId);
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
        issues.push('Missing endpoint ' + el.id);
    }
  }
  return {
    revision: revisionOf(store.spaceDoc),
    issues: issues.slice(0, 200),
    total: issues.length,
  };
}
