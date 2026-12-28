import type * as Y from 'yjs';

export const canvasBindingStorageKey = 'affine:spreadsheet';

export type ConnectorStyleField = 'strokeWidth' | 'stroke';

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
    /^(shape-label:|connector-label:|connector-style:)/.test(key)
  );
}

export function rawCanvasBindingElementId(key: string) {
  if (key.startsWith('shape-label:')) return key.slice('shape-label:'.length);
  if (key.startsWith('connector-label:'))
    return key.slice('connector-label:'.length);
  if (key.startsWith('connector-style:')) {
    const end = key.lastIndexOf(':');
    if (end >= 'connector-style:'.length)
      return key.slice('connector-style:'.length, end);
  }
  return undefined;
}

export function hasCanvasBinding(doc: Y.Doc, id: string) {
  return rawCanvasBindingKeys(doc).some(
    key => rawCanvasBindingElementId(key) === id
  );
}

export function parseConnectorStyleValue(
  field: ConnectorStyleField,
  value: string
) {
  if (field === 'stroke')
    return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
  if (!/^\d+(?:\.\d+)?$/.test(value)) return;
  const width = Number(value);
  return Number.isFinite(width) && width >= 1 && width <= 16
    ? width
    : undefined;
}
