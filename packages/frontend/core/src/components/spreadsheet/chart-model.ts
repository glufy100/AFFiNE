import { address, coordinates, type SheetMap } from './model';

export const chartPrefix = 'chart:';
export const chartPointLimit = 100;
export const chartRangeLength = 24;
export const chartTypes = {
  bar: 'Colonnes',
  line: 'Courbe',
  pie: 'Secteurs',
};

export type ChartType = keyof typeof chartTypes;

export type ChartOptions = {
  title: string;
  type: ChartType;
  labels: string;
  values: string;
};

export type ChartSnapshot = {
  title: string;
  type: ChartType;
  points: { label: string; value: number }[];
};

export type SheetChart =
  | { kind: 'range'; options: ChartOptions }
  | { kind: 'snapshot'; snapshot: ChartSnapshot };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isChartType(value: unknown): value is ChartType {
  return typeof value === 'string' && Object.hasOwn(chartTypes, value);
}

function decode(source: string) {
  if (source.length > 100_000) return undefined;
  try {
    const data: unknown = JSON.parse(source);
    return record(data) ? data : undefined;
  } catch {
    return undefined;
  }
}

function readSnapshot(data: unknown): ChartSnapshot | undefined {
  if (
    !record(data) ||
    typeof data.title !== 'string' ||
    data.title.length > 120 ||
    !isChartType(data.type) ||
    !Array.isArray(data.points) ||
    data.points.length > chartPointLimit
  )
    return undefined;
  const points: ChartSnapshot['points'] = [];
  for (const point of data.points) {
    if (
      !record(point) ||
      typeof point.label !== 'string' ||
      point.label.length > 100 ||
      typeof point.value !== 'number' ||
      !Number.isFinite(point.value)
    )
      return undefined;
    points.push({ label: point.label, value: point.value });
  }
  return { title: data.title, type: data.type, points };
}

export function parseChartFile(source: string) {
  const data = decode(source);
  return data?.format === 'affine-spreadsheet-chart-v1'
    ? readSnapshot(data.chart)
    : undefined;
}

export function chartFile(snapshot: ChartSnapshot) {
  return JSON.stringify({
    format: 'affine-spreadsheet-chart-v1',
    chart: snapshot,
  });
}

export function chartRange(source: string): string[] {
  const match =
    /^([a-z]{1,3}[1-9]\d{0,6})(?:\s*:\s*([a-z]{1,3}[1-9]\d{0,6}))?$/i.exec(
      source.trim()
    );
  if (!match) return [];
  const first = coordinates(match[1].toUpperCase());
  const last = coordinates((match[2] ?? match[1]).toUpperCase());
  if (!first || !last) return [];
  if (first.column !== last.column && first.row !== last.row) return [];
  const count =
    Math.max(
      Math.abs(first.row - last.row),
      Math.abs(first.column - last.column)
    ) + 1;
  if (count > chartPointLimit) return [];
  const row = Math.min(first.row, last.row);
  const column = Math.min(first.column, last.column);
  if (first.column === last.column)
    return Array.from({ length: count }, (_, index) =>
      address(row + index, column)
    );
  return Array.from({ length: count }, (_, index) =>
    address(row, column + index)
  );
}

export function chartsIn(map: SheetMap) {
  const charts: { key: string; chart: SheetChart }[] = [];
  map.forEach((value, key) => {
    if (!key.startsWith(chartPrefix)) return;
    const data = decode(value);
    if (!data) return;
    if (data.kind === 'snapshot') {
      const snapshot = readSnapshot(data.snapshot);
      if (snapshot) charts.push({ key, chart: { kind: 'snapshot', snapshot } });
    } else if (data.kind === 'range' && record(data.options)) {
      const { title, type, labels, values } = data.options;
      if (
        typeof title === 'string' &&
        title.length <= 120 &&
        isChartType(type) &&
        typeof labels === 'string' &&
        labels.length <= chartRangeLength &&
        typeof values === 'string' &&
        values.length <= chartRangeLength
      ) {
        charts.push({
          key,
          chart: { kind: 'range', options: { title, type, labels, values } },
        });
      }
    }
  });
  return charts;
}

export function chartSnapshot(
  chart: SheetChart,
  calculate: (address: string) => string
): ChartSnapshot {
  if (chart.kind === 'snapshot') return chart.snapshot;
  const { title, type, labels, values } = chart.options;
  const labelRange = chartRange(labels);
  const points = chartRange(values).flatMap((cell, index) => {
    const raw = calculate(cell).trim();
    const value = Number(raw.replace(',', '.'));
    if (!raw || !Number.isFinite(value)) return [];
    const label = labelRange[index] && calculate(labelRange[index]).trim();
    return [{ label: label?.slice(0, 100) || cell, value }];
  });
  return { title, type, points };
}
