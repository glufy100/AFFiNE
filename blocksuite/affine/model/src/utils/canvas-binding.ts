import type * as Y from 'yjs';

export const canvasBindingStorageKey = 'affine:spreadsheet';

export type ConnectorStyleField = 'strokeWidth' | 'stroke';
export type ShapeStyleField = 'strokeWidth' | 'strokeColor' | 'fillColor';
export type CanvasStyleField = ConnectorStyleField | ShapeStyleField;

export function shapeStyleBindingKey(id: string, field: ShapeStyleField) {
  return 'shape-style:' + id + ':' + field;
}

export function canvasStyleBindingKey(
  kind: 'shape' | 'connector',
  id: string,
  field: CanvasStyleField
) {
  return kind + '-style:' + id + ':' + field;
}

export function connectorStyleBindingKey(
  id: string,
  field: ConnectorStyleField
) {
  return 'connector-style:' + id + ':' + field;
}

// Check raw metadata: unavailable, malformed or over-limit references may
// still own a canonical source and must not silently disappear.
export function rawCanvasBindingKeys(doc: Y.Doc) {
  if (!doc.share.has(canvasBindingStorageKey)) return [];
  return [...doc.getMap(canvasBindingStorageKey).keys()].filter(key =>
    /^(shape-label:|connector-label:|group-label:|frame-label:|shape-style:|connector-style:)/.test(
      key
    )
  );
}

export function rawCanvasBindingElementId(key: string) {
  if (key.startsWith('shape-label:')) return key.slice('shape-label:'.length);
  if (key.startsWith('connector-label:'))
    return key.slice('connector-label:'.length);
  if (key.startsWith('group-label:')) return key.slice('group-label:'.length);
  if (key.startsWith('frame-label:')) return key.slice('frame-label:'.length);
  for (const prefix of ['connector-style:', 'shape-style:']) {
    if (!key.startsWith(prefix)) continue;
    const end = key.lastIndexOf(':');
    if (end >= prefix.length) return key.slice(prefix.length, end);
  }
  return undefined;
}

export function hasCanvasBinding(doc: Y.Doc, id: string) {
  return rawCanvasBindingKeys(doc).some(
    key => rawCanvasBindingElementId(key) === id
  );
}

export function parseCanvasStyleValue(field: CanvasStyleField, value: string) {
  if (field !== 'strokeWidth')
    return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
  if (!/^\d+(?:\.\d+)?$/.test(value)) return;
  const width = Number(value);
  return Number.isFinite(width) && width >= 1 && width <= 16
    ? width
    : undefined;
}

export function parseConnectorStyleValue(
  field: ConnectorStyleField,
  value: string
) {
  return parseCanvasStyleValue(field, value);
}

export function parseShapeStyleValue(field: ShapeStyleField, value: string) {
  return parseCanvasStyleValue(field, value);
}

export function hasBoundCanvasStyle(
  doc: Y.Doc,
  kind: string,
  id: string,
  properties: readonly string[]
) {
  if (!doc.share.has(canvasBindingStorageKey)) return false;
  const map = doc.getMap(canvasBindingStorageKey);
  const fields =
    kind === 'connector'
      ? (['strokeWidth', 'stroke'] as const)
      : kind === 'shape'
        ? (['strokeWidth', 'strokeColor', 'fillColor'] as const)
        : [];
  return fields.some(
    field =>
      (properties.includes(field) ||
        (field === 'fillColor' && properties.includes('filled'))) &&
      map.has(canvasStyleBindingKey(kind as 'shape' | 'connector', id, field))
  );
}

export function hasBoundGroupTitle(doc: Y.Doc, id: string) {
  return (
    doc.share.has(canvasBindingStorageKey) &&
    doc.getMap(canvasBindingStorageKey).has('group-label:' + id)
  );
}

export function hasBoundFrameTitle(doc: Y.Doc, id: string) {
  return (
    doc.share.has(canvasBindingStorageKey) &&
    doc.getMap(canvasBindingStorageKey).has('frame-label:' + id)
  );
}
