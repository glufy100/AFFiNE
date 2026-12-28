import type {
  ConnectorStyleField,
  ShapeStyleField,
} from '@blocksuite/affine/model';
export {
  connectorStyleBindingKey,
  type ConnectorStyleField,
  parseConnectorStyleValue,
  parseShapeStyleValue,
  shapeStyleBindingKey,
  type ShapeStyleField,
} from '@blocksuite/affine/model';
import type { SheetChart } from './chart-model';
import type { SheetMap } from './model';
export type LinkSpec = {
  sourceDocId: string;
  range: string;
  sourceRange?: string;
  databaseId?: string;
  rowIds?: string[];
  columns?: string[];
  header?: boolean;
};
export type ChartReference = {
  kind: 'reference';
  sourceDocId: string;
  chartId: string;
};
export function chartReference(
  map: SheetMap,
  key: string
): ChartReference | undefined {
  const raw = map.get(key);
  if (!key.startsWith('chart:') || !raw) return;
  try {
    const ref = JSON.parse(raw);
    if (
      ref?.kind === 'reference' &&
      typeof ref.sourceDocId === 'string' &&
      ref.sourceDocId &&
      typeof ref.chartId === 'string' &&
      ref.chartId
    )
      return {
        kind: 'reference',
        sourceDocId: ref.sourceDocId,
        chartId: ref.chartId,
      };
  } catch {
    /* Invalid metadata is not a link. */
  }
  return;
}
export function chartReferences(map: SheetMap) {
  const refs = new Map<string, ChartReference>();
  for (const key of map.keys()) {
    const ref = chartReference(map, key);
    if (ref) refs.set(key, ref);
  }
  return refs;
}
export function protectedChart(map: SheetMap, key: string) {
  return map.has('chart-protected:' + key);
}
// A writer capability exists only while its authorized source handles are
// mounted. It is never serialized into a destination document.
export type CellWriter = {
  canWrite(cell: string, sourceDocId?: string, view?: string): boolean;
  capture?(cell: string, view: string): (() => boolean) | undefined;
  identity?(cell: string, view: string): string | undefined;
  authority(
    cell: string,
    view: string,
    sourceDocId?: string
  ): { selected: boolean; editable: boolean };
  setAuthority(
    cell: string,
    view: string,
    sourceDocId?: string,
    stillCurrent?: () => boolean
  ): Promise<boolean>;
  write(
    cell: string,
    value: string,
    expected: string,
    sourceDocId?: string,
    stillCurrent?: () => boolean,
    view?: string
  ): Promise<boolean>;
};
const writers = new WeakMap<SheetMap, CellWriter>();

export function registerCellWriter(map: SheetMap, writer: CellWriter) {
  writers.set(map, writer);
  return () => {
    if (writers.get(map) === writer) writers.delete(map);
  };
}

/** Capture identity as well as displayed value when a grid draft starts. */
export function captureLiveCell(map: SheetMap, cell: string, view: string) {
  return writers.get(map)?.capture?.(cell, view);
}

/** Ephemeral draft identity: never persisted or returned through MCP. */
export function liveCellIdentity(map: SheetMap, cell: string, view: string) {
  return writers.get(map)?.identity?.(cell, view);
}

export function canWriteLiveCell(
  map: SheetMap,
  cell: string,
  sourceDocId?: string,
  view?: string
) {
  return writers.get(map)?.canWrite(cell, sourceDocId, view) === true;
}

export function writeLiveCell(
  map: SheetMap,
  cell: string,
  value: string,
  expected: string,
  sourceDocId?: string,
  stillCurrent?: () => boolean,
  view?: string
) {
  return (
    writers
      .get(map)
      ?.write(cell, value, expected, sourceDocId, stillCurrent, view) ??
    Promise.resolve(false)
  );
}

// The authority is stored beside the canonical cell, not in a linked
// view. The canonical sheet is identified by the key's Y.Doc and cell.
// Remote representations use deterministic document/view/cell identities.
export function cellAuthority(map: SheetMap, cell: string) {
  return map.get('authority:' + cell);
}

export function sourceExclusive(map: SheetMap, cell: string) {
  return cellAuthority(map, cell) !== undefined;
}

export function canonicalCellWritable(
  map: SheetMap,
  cell: string,
  writer = 'sheet'
) {
  const authority = cellAuthority(map, cell);
  return authority === undefined || authority === writer;
}

export function setSourceExclusive(
  map: SheetMap,
  cell: string,
  exclusive: boolean,
  writer = 'sheet'
) {
  const key = 'authority:' + cell;
  if (exclusive) map.set(key, writer);
  else map.delete(key);
}

export function liveCellAuthority(
  map: SheetMap,
  cell: string,
  view: string,
  sourceDocId?: string
) {
  return (
    writers.get(map)?.authority(cell, view, sourceDocId) ?? {
      selected: false,
      editable: false,
    }
  );
}

export function toggleLiveCellAuthority(
  map: SheetMap,
  cell: string,
  view: string,
  sourceDocId?: string,
  stillCurrent?: () => boolean
) {
  return (
    writers.get(map)?.setAuthority(cell, view, sourceDocId, stillCurrent) ??
    Promise.resolve(false)
  );
}

type Values = {
  charts?: Map<string, SheetChart>;
  cells: Map<string, string>;
  sources: Map<string, (cell: string) => string>;
  issues: string[];
  // Unreadable sources are inconclusive, not proof of a damaged link.
  inaccessibleIssues?: Set<number>;
  // Pinned references are real formula reference errors, not literal text.
  referenceErrors?: Set<string>;
};
// Values are never written into the destination Y.Doc. They are scoped to
// this client's live, authorized document handles and discarded on release.
const state = new WeakMap<SheetMap, Values>();
const listeners = new WeakMap<SheetMap, Set<() => void>>();
export function projections(map: SheetMap) {
  return state.get(map);
}
export function publish(map: SheetMap, next: Values | undefined) {
  if (next) state.set(map, next);
  else state.delete(map);
  for (const listener of listeners.get(map) ?? []) listener();
}
export function onProjection(map: SheetMap, fn: () => void) {
  let set = listeners.get(map);
  if (!set) listeners.set(map, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}
export function links(map: SheetMap) {
  const result: LinkSpec[] = [];
  for (const [k, v] of map) {
    if (!k.startsWith('link:')) continue;
    try {
      const spec = JSON.parse(v);
      if (
        typeof spec?.range === 'string' &&
        typeof spec.sourceDocId === 'string' &&
        (!spec.columns ||
          (Array.isArray(spec.columns) &&
            spec.columns.every((s: unknown) => typeof s === 'string'))) &&
        (!spec.sourceRange || typeof spec.sourceRange === 'string') &&
        (!spec.databaseId || typeof spec.databaseId === 'string') &&
        spec.range === k.slice(5)
      )
        result.push(spec);
    } catch {
      /* leave corrupted entries untouched */
    }
  }
  return result;
}
export function linkedCell(map: SheetMap, cell: string) {
  return state.get(map)?.cells.get(cell);
}

export type ShapeLabelBinding = {
  sourceDocId: string;
  cell: string;
  prefix?: string;
  suffix?: string;
};

export type CanvasLabelKind = 'shape' | 'connector' | 'group' | 'frame';
export type CanvasLabelBinding = ShapeLabelBinding & { kind: CanvasLabelKind };

export function canvasLabelBindingKey(
  kind: CanvasLabelKind,
  elementId: string
) {
  return `${kind}-label:${elementId}`;
}

export function parseLabelBinding(
  raw: string | undefined
): ShapeLabelBinding | undefined {
  if (raw === undefined) return;
  try {
    const v = JSON.parse(raw);
    if (
      typeof v?.sourceDocId === 'string' &&
      v.sourceDocId &&
      typeof v.cell === 'string' &&
      /^[A-Z]{1,3}[1-9][0-9]{0,5}$/.test(v.cell) &&
      (v.prefix === undefined || typeof v.prefix === 'string') &&
      (v.suffix === undefined || typeof v.suffix === 'string')
    )
      return {
        sourceDocId: v.sourceDocId,
        cell: v.cell,
        prefix: v.prefix?.slice(0, 200),
        suffix: v.suffix?.slice(0, 200),
      };
  } catch {
    // Malformed records are never executed.
  }
  return;
}

function labelBindings(map: SheetMap, kind: CanvasLabelKind) {
  const values = new Map<string, ShapeLabelBinding>();
  const prefix = canvasLabelBindingKey(kind, '');
  for (const [key, raw] of map) {
    if (!key.startsWith(prefix)) continue;
    const binding = parseLabelBinding(raw);
    if (binding) values.set(key.slice(prefix.length), binding);
    if (values.size >= 100) break;
  }
  return values;
}

// Preserve the existing shape-only API and identity for historical documents.
export function shapeLabelBindings(map: SheetMap) {
  return labelBindings(map, 'shape');
}

export function connectorLabelBindings(map: SheetMap) {
  return labelBindings(map, 'connector');
}

export function groupLabelBindings(map: SheetMap) {
  return labelBindings(map, 'group');
}
export function frameLabelBindings(map: SheetMap) {
  return labelBindings(map, 'frame');
}
export function canvasLabelBindings(map: SheetMap) {
  const bindings = new Map<string, CanvasLabelBinding>();
  for (const [id, binding] of shapeLabelBindings(map))
    bindings.set(id, { ...binding, kind: 'shape' });
  for (const [id, binding] of connectorLabelBindings(map)) {
    if (bindings.size >= 100) break;
    if (!bindings.has(id)) bindings.set(id, { ...binding, kind: 'connector' });
  }
  for (const [id, binding] of groupLabelBindings(map)) {
    if (!bindings.has(id)) bindings.set(id, { ...binding, kind: 'group' });
  }
  for (const [id, binding] of frameLabelBindings(map)) {
    if (!bindings.has(id)) bindings.set(id, { ...binding, kind: 'frame' });
  }
  return bindings;
}

// Typed properties share one reader; preserve the connector's public API.
type StyleBinding<Field extends string> = {
  elementId: string;
  field: Field;
  sourceDocId: string;
  cell: string;
};
export type ConnectorStyleBinding = StyleBinding<ConnectorStyleField>;
export type ShapeStyleBinding = StyleBinding<ShapeStyleField>;

/** The caller must whitelist field for the target element kind. */
export function parseStyleBindingValue<Field extends string>(
  raw: string | undefined,
  elementId: string,
  field: Field
): StyleBinding<Field> | undefined {
  if (raw === undefined) return;
  try {
    const value = JSON.parse(raw);
    if (
      typeof value?.sourceDocId === 'string' &&
      value.sourceDocId &&
      typeof value.cell === 'string' &&
      /^[A-Z]{1,3}[1-9][0-9]{0,5}$/.test(value.cell)
    )
      return {
        elementId,
        field,
        sourceDocId: value.sourceDocId,
        cell: value.cell,
      };
  } catch {
    // Malformed references are never executed.
  }
  return;
}

function readStyleBindings<Field extends string>(
  map: SheetMap,
  kind: 'shape' | 'connector',
  fields: readonly Field[]
) {
  const values = new Map<string, StyleBinding<Field>>();
  const prefix = kind + '-style:';
  for (const [key, raw] of map) {
    if (!key.startsWith(prefix)) continue;
    const last = key.lastIndexOf(':');
    const elementId = key.slice(prefix.length, last);
    const field = key.slice(last + 1) as Field;
    if (!elementId || !fields.includes(field)) continue;
    const binding = parseStyleBindingValue(raw, elementId, field);
    if (binding) values.set(key, binding);
    if (values.size >= 100) break;
  }
  return values;
}
export function connectorStyleBindings(map: SheetMap) {
  return readStyleBindings(map, 'connector', [
    'strokeWidth',
    'stroke',
  ] as const);
}
export function shapeStyleBindings(map: SheetMap) {
  return readStyleBindings(map, 'shape', [
    'strokeWidth',
    'strokeColor',
    'fillColor',
  ] as const);
}
