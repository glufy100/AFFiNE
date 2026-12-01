import { describe, expect, it } from 'vitest';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';

import {
  chartFile,
  chartRange,
  chartsIn,
  chartSnapshot,
  parseChartFile,
} from './chart-model';
import { cellStyle, setCellStyle } from './format';
import { sheetCalculator, sheetMap } from './model';

describe('spreadsheet charts and formats', () => {
  it('accepts horizontal and vertical ranges within the grid', () => {
    expect(chartRange(' c4 : A4 ')).toEqual(['A4', 'B4', 'C4']);
    expect(chartRange('Z80:Z79')).toEqual(['Z79', 'Z80']);
    expect(chartRange('A1:B2')).toEqual([]);
    expect(chartRange('XFE81')).toEqual([]);
    expect(chartRange('XFC1048576:XFD1048576')).toEqual([
      'XFC1048576',
      'XFD1048576',
    ]);
    expect(chartRange('A1:A1048576')).toEqual([]);
  });

  it('syncs chart definitions and formatting and imports a portable snapshot', () => {
    const first = new Doc();
    const second = new Doc();
    try {
      const map = sheetMap({ doc: { yDoc: first } });
      const copy = sheetMap({ doc: { yDoc: second } });
      map.set('A1', 'Janvier');
      map.set('B1', '3,5');
      map.set('B2', '=MAX(B1;7)');
      setCellStyle(map, 'B2', 'italic', '1');
      map.set(
        'chart:budget',
        JSON.stringify({
          kind: 'range',
          options: {
            title: 'Budget',
            type: 'line',
            labels: 'A1:A2',
            values: 'B1:B2',
          },
        })
      );
      applyUpdate(second, encodeStateAsUpdate(first));

      expect(cellStyle(copy, 'B2', 'italic')).toBe('1');
      const chart = chartsIn(copy)[0]?.chart;
      expect(chart).toBeDefined();
      if (!chart) return;
      const snapshot = chartSnapshot(
        chart,
        sheetCalculator(address => copy.get(address))
      );
      expect(snapshot.points).toEqual([
        { label: 'Janvier', value: 3.5 },
        { label: 'B2', value: 7 },
      ]);
      expect(parseChartFile(chartFile(snapshot))).toEqual(snapshot);
      expect(
        parseChartFile(
          '{"format":"affine-spreadsheet-chart-v1","chart":{"title":"Bad","type":"unknown","points":[]}}'
        )
      ).toBeUndefined();
    } finally {
      first.destroy();
      second.destroy();
    }
  });
});
